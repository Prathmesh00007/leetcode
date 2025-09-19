import os
import json
import time
import logging
import threading
import subprocess
import tempfile
import shutil
from typing import Dict, List, Optional, Tuple
import psycopg2
import redis
import pika
import docker
import requests
from minio import Minio
from datetime import datetime

# Configure logging
logging.basicConfig(level=logging.INFO, format='%(asctime)s - %(levelname)s - %(message)s')
logger = logging.getLogger(__name__)

class ExecutorWorker:
    def __init__(self):
        # Database connection
        self.db_conn = psycopg2.connect(os.environ["DATABASE_URL"])
        self.db_conn.autocommit = True
        
        # Redis connection
        self.redis_client = redis.Redis.from_url(os.environ["REDIS_URL"])
        
        # MinIO client
        self.minio_client = Minio(
            os.environ["MINIO_ENDPOINT"],
            access_key=os.environ["MINIO_ACCESS_KEY"],
            secret_key=os.environ["MINIO_SECRET_KEY"],
            secure=False
        )
        
        # Docker client
        self.docker_client = docker.from_env()
        
        # Language configurations
        self.language_configs = {
            "python": {
                "image": "python:3.11-alpine",
                "compile_cmd": None,
                "run_cmd": "python /workspace/solution.py",
                "file_ext": "py"
            },
            "cpp": {
                "image": "gcc:latest",
                "compile_cmd": "g++ -std=c++17 -O2 -o /workspace/solution /workspace/solution.cpp",
                "run_cmd": "/workspace/solution",
                "file_ext": "cpp"
            },
            "java": {
                "image": "openjdk:17-alpine",
                "compile_cmd": "javac -d /workspace /workspace/Solution.java",
                "run_cmd": "java -cp /workspace Solution",
                "file_ext": "java"
            },
            "javascript": {
                "image": "node:18-alpine",
                "compile_cmd": None,
                "run_cmd": "node /workspace/solution.js",
                "file_ext": "js"
            },
            "go": {
                "image": "golang:1.21-alpine",
                "compile_cmd": "go build -o /workspace/solution /workspace/solution.go",
                "run_cmd": "/workspace/solution",
                "file_ext": "go"
            }
        }
        
        # Security configurations
        self.security_options = [
            "--cpus=1.0",
            "--memory=512m",
            "--memory-swap=512m",
            "--pids-limit=64",
            "--read-only",
            "--network=none",
            "--cap-drop=ALL",
            "--security-opt=no-new-privileges",
            "--user=nobody"
        ]

    def connect_rabbitmq(self):
        """Connect to RabbitMQ and start consuming messages"""
        connection = pika.BlockingConnection(pika.URLParameters(os.environ["RABBITMQ_URL"]))
        channel = connection.channel()
        
        # Declare queue
        channel.queue_declare(queue='judge_queue', durable=True, arguments={'x-max-priority': 10})
        
        # Set QoS to process one message at a time
        channel.basic_qos(prefetch_count=1)
        
        # Set up consumer
        channel.basic_consume(queue='judge_queue', on_message_callback=self.process_submission)
        
        logger.info("Executor worker started. Waiting for submissions...")
        channel.start_consuming()

    def process_submission(self, ch, method, properties, body):
        """Process a submission from the queue"""
        try:
            job_data = json.loads(body.decode())
            logger.info(f"Processing submission {job_data['submissionId']}")
            
            # Update submission status to RUNNING
            self.update_submission_status(job_data['submissionId'], 'RUNNING')
            
            # Execute the submission
            result = self.execute_submission(job_data)
            
            # Store verdict and update submission
            self.store_verdict(job_data['submissionId'], result)
            
            # Update leaderboard if it's a contest submission and accepted
            if job_data.get('contestId') and result['status'] == 'ACCEPTED':
                self.update_leaderboard(job_data, result)
            
            # Acknowledge message
            ch.basic_ack(delivery_tag=method.delivery_tag)
            logger.info(f"Completed submission {job_data['submissionId']} with status {result['status']}")
            
        except Exception as e:
            logger.error(f"Error processing submission: {e}")
            ch.basic_nack(delivery_tag=method.delivery_tag, requeue=True)

    def execute_submission(self, job_data: Dict) -> Dict:
        """Execute a single submission against all test cases"""
        submission_id = job_data['submissionId']
        language = job_data['language']
        code = job_data['code']
        time_limit_ms = job_data['timeLimitMs']
        memory_limit_mb = job_data['memoryLimitMb']
        problem_id = job_data['problemId']
        
        if language not in self.language_configs:
            return {
                'status': 'SYSTEM_ERROR',
                'test_results': [],
                'compile_error': f'Unsupported language: {language}'
            }
        
        lang_config = self.language_configs[language]
        
        # Create temporary workspace
        with tempfile.TemporaryDirectory() as workspace:
            try:
                # Prepare code file
                code_file = self.prepare_code_file(workspace, code, language, lang_config['file_ext'])
                
                # Compile if necessary
                if lang_config['compile_cmd']:
                    compile_result = self.compile_code(workspace, lang_config, time_limit_ms)
                    if not compile_result['success']:
                        return {
                            'status': 'COMPILATION_ERROR',
                            'test_results': [],
                            'compile_error': compile_result['error']
                        }
                
                # Get test cases
                test_cases = self.get_test_cases(problem_id)
                if not test_cases:
                    return {
                        'status': 'SYSTEM_ERROR',
                        'test_results': [],
                        'compile_error': 'No test cases found'
                    }
                
                # Run against all test cases
                test_results = []
                total_time_ms = 0
                max_memory_kb = 0
                
                for i, test_case in enumerate(test_cases):
                    result = self.run_single_test(
                        workspace, 
                        lang_config, 
                        test_case, 
                        time_limit_ms, 
                        memory_limit_mb
                    )
                    
                    test_results.append({
                        'test_id': test_case['id'],
                        'status': result['status'],
                        'time_ms': result.get('time_ms', 0),
                        'memory_kb': result.get('memory_kb', 0),
                        'expected_output': result.get('expected_output', ''),
                        'actual_output': result.get('actual_output', ''),
                        'error': result.get('error', '')
                    })
                    
                    total_time_ms += result.get('time_ms', 0)
                    max_memory_kb = max(max_memory_kb, result.get('memory_kb', 0))
                    
                    # Early termination on wrong answer for efficiency
                    if result['status'] != 'ACCEPTED':
                        break
                
                # Determine final status
                final_status = self.determine_final_status(test_results)
                score = self.calculate_score(test_results, job_data.get('maxPoints', 100))
                
                return {
                    'status': final_status,
                    'test_results': test_results,
                    'total_time_ms': total_time_ms,
                    'max_memory_kb': max_memory_kb,
                    'score': score
                }
                
            except Exception as e:
                logger.error(f"Execution error for submission {submission_id}: {e}")
                return {
                    'status': 'SYSTEM_ERROR',
                    'test_results': [],
                    'compile_error': str(e)
                }

    def prepare_code_file(self, workspace: str, code: str, language: str, file_ext: str) -> str:
        """Prepare code file for execution"""
        if language == 'java':
            # Extract class name for Java
            filename = 'Solution.java'
        else:
            filename = f'solution.{file_ext}'
        
        code_file = os.path.join(workspace, filename)
        with open(code_file, 'w') as f:
            f.write(code)
        
        return code_file

    def compile_code(self, workspace: str, lang_config: Dict, time_limit_ms: int) -> Dict:
        """Compile code if necessary"""
        try:
            # Create temporary container for compilation
            result = self.docker_client.containers.run(
                lang_config['image'],
                command=f'sh -c "{lang_config["compile_cmd"]}"',
                volumes={workspace: {'bind': '/workspace', 'mode': 'rw'}},
                working_dir='/workspace',
                remove=True,
                stdout=True,
                stderr=True,
                timeout=time_limit_ms // 1000,
                **{k[2:]: v for k, v in zip(self.security_options[::2], self.security_options[1::2]) if k.startswith('--')}
            )
            
            return {'success': True, 'output': result.decode()}
            
        except docker.errors.ContainerError as e:
            return {'success': False, 'error': e.stderr.decode()}
        except Exception as e:
            return {'success': False, 'error': str(e)}

    def run_single_test(self, workspace: str, lang_config: Dict, test_case: Dict, time_limit_ms: int, memory_limit_mb: int) -> Dict:
        """Run code against a single test case"""
        try:
            # Download test input
            input_data = self.download_test_file(test_case['input_path'])
            expected_output = self.download_test_file(test_case['output_path']).strip()
            
            # Create input file
            input_file = os.path.join(workspace, 'input.txt')
            with open(input_file, 'w') as f:
                f.write(input_data)
            
            # Prepare run command
            run_cmd = f'{lang_config["run_cmd"]} < /workspace/input.txt'
            
            start_time = time.time()
            
            # Run in container
            container = self.docker_client.containers.run(
                lang_config['image'],
                command=f'sh -c "{run_cmd}"',
                volumes={workspace: {'bind': '/workspace', 'mode': 'ro'}},
                working_dir='/workspace',
                remove=True,
                stdout=True,
                stderr=True,
                timeout=time_limit_ms // 1000,
                mem_limit=f'{memory_limit_mb}m',
                detach=False
            )
            
            execution_time_ms = int((time.time() - start_time) * 1000)
            actual_output = container.decode().strip()
            
            # Compare outputs
            if actual_output == expected_output:
                return {
                    'status': 'ACCEPTED',
                    'time_ms': execution_time_ms,
                    'memory_kb': 0,  # Docker doesn't easily provide memory usage
                    'expected_output': expected_output,
                    'actual_output': actual_output
                }
            else:
                return {
                    'status': 'WRONG_ANSWER',
                    'time_ms': execution_time_ms,
                    'memory_kb': 0,
                    'expected_output': expected_output,
                    'actual_output': actual_output
                }
                
        except docker.errors.ContainerError as e:
            stderr = e.stderr.decode() if e.stderr else ""
            if "timeout" in stderr.lower():
                return {'status': 'TIME_LIMIT_EXCEEDED', 'error': 'Time limit exceeded'}
            else:
                return {'status': 'RUNTIME_ERROR', 'error': stderr}
        except Exception as e:
            return {'status': 'SYSTEM_ERROR', 'error': str(e)}

    def download_test_file(self, object_name: str) -> str:
        """Download test file from MinIO"""
        try:
            response = self.minio_client.get_object('testcases', object_name)
            return response.read().decode('utf-8')
        except Exception as e:
            logger.error(f"Error downloading test file {object_name}: {e}")
            raise

    def get_test_cases(self, problem_id: str) -> List[Dict]:
        """Get test cases for a problem from database"""
        cursor = self.db_conn.cursor()
        cursor.execute("""
            SELECT id, "inputPath", "outputPath", "isSample", "order"
            FROM testcases 
            WHERE "problemId" = %s 
            ORDER BY "order"
        """, (problem_id,))
        
        results = cursor.fetchall()
        return [
            {
                'id': row[0],
                'input_path': row[1],
                'output_path': row[2],
                'is_sample': row[3],
                'order': row[4]
            }
            for row in results
        ]

    def determine_final_status(self, test_results: List[Dict]) -> str:
        """Determine final submission status based on test results"""
        if not test_results:
            return 'SYSTEM_ERROR'
        
        for result in test_results:
            if result['status'] != 'ACCEPTED':
                return result['status']
        
        return 'ACCEPTED'

    def calculate_score(self, test_results: List[Dict], max_points: int) -> int:
        """Calculate score based on test results"""
        if not test_results:
            return 0
        
        passed_tests = sum(1 for result in test_results if result['status'] == 'ACCEPTED')
        total_tests = len(test_results)
        
        if passed_tests == total_tests:
            return max_points
        else:
            return 0  # All or nothing scoring for contests

    def update_submission_status(self, submission_id: str, status: str):
        """Update submission status in database"""
        cursor = self.db_conn.cursor()
        cursor.execute("""
            UPDATE submissions 
            SET status = %s 
            WHERE id = %s
        """, (status, submission_id))

    def store_verdict(self, submission_id: str, result: Dict):
        """Store verdict and update submission with final results"""
        cursor = self.db_conn.cursor()
        
        # Update submission
        cursor.execute("""
            UPDATE submissions 
            SET status = %s, "timeMs" = %s, "memoryKb" = %s, score = %s
            WHERE id = %s
        """, (
            result['status'],
            result.get('total_time_ms'),
            result.get('max_memory_kb'),
            result.get('score', 0),
            submission_id
        ))
        
        # Insert verdict
        cursor.execute("""
            INSERT INTO verdicts ("submissionId", "finalStatus", "testResults", "compileError")
            VALUES (%s, %s, %s, %s)
        """, (
            submission_id,
            result['status'],
            json.dumps(result.get('test_results', [])),
            result.get('compile_error')
        ))
        
        # Notify WebSocket hub about submission update
        try:
            requests.post(f'http://websocket-hub:3006/broadcast/submission/{submission_id}', 
                         json={
                             'status': result['status'],
                             'score': result.get('score', 0),
                             'timeMs': result.get('total_time_ms'),
                             'memoryKb': result.get('max_memory_kb')
                         })
        except Exception as e:
            logger.error(f"Failed to notify WebSocket hub: {e}")

    def update_leaderboard(self, job_data: Dict, result: Dict):
        """Update contest leaderboard for accepted submissions"""
        try:
            # Get user info
            cursor = self.db_conn.cursor()
            cursor.execute('SELECT username FROM users WHERE id = %s', (job_data['userId'],))
            user_result = cursor.fetchone()
            
            if not user_result:
                logger.error(f"User not found: {job_data['userId']}")
                return
            
            username = user_result[0]
            
            # Check if this is the first AC for this problem in this contest
            cursor.execute("""
                SELECT COUNT(*) FROM submissions 
                WHERE "userId" = %s AND "contestId" = %s AND "problemId" = %s AND status = 'ACCEPTED'
                AND "createdAt" < (SELECT "createdAt" FROM submissions WHERE id = %s)
            """, (job_data['userId'], job_data['contestId'], job_data['problemId'], job_data['submissionId']))
            
            previous_ac_count = cursor.fetchone()[0]
            
            # Only update leaderboard for first AC
            if previous_ac_count == 0:
                # Get submission time for penalty calculation
                cursor.execute('SELECT EXTRACT(EPOCH FROM "createdAt") * 1000 FROM submissions WHERE id = %s', 
                             (job_data['submissionId'],))
                submission_time_ms = int(cursor.fetchone()[0])
                
                # Update leaderboard
                requests.post(f'http://leaderboard:3004/{job_data["contestId"]}/update', 
                             json={
                                 'userId': job_data['userId'],
                                 'username': username,
                                 'deltaPoints': result.get('score', job_data.get('maxPoints', 100)),
                                 'submissionTimeMs': submission_time_ms
                             })
                
        except Exception as e:
            logger.error(f"Failed to update leaderboard: {e}")

def main():
    """Main function to start the executor worker"""
    worker = ExecutorWorker()
    
    # Start worker
    try:
        worker.connect_rabbitmq()
    except KeyboardInterrupt:
        logger.info("Executor worker stopped by user")
    except Exception as e:
        logger.error(f"Executor worker error: {e}")
        raise

if __name__ == "__main__":
    main()
