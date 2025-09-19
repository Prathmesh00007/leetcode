#!/bin/bash

# Build secure judge images for different languages
echo "Building judge images..."

# Python judge image
cat > Dockerfile.python << EOF
FROM python:3.11-alpine
RUN adduser -D -s /bin/sh judge
USER judge
WORKDIR /workspace
EOF

docker build -f Dockerfile.python -t judge-python:latest .

# C++ judge image  
cat > Dockerfile.cpp << EOF
FROM gcc:latest
RUN adduser --disabled-password --gecos '' judge
USER judge
WORKDIR /workspace
EOF

docker build -f Dockerfile.cpp -t judge-cpp:latest .

# Java judge image
cat > Dockerfile.java << EOF
FROM openjdk:17-alpine
RUN adduser -D -s /bin/sh judge
USER judge
WORKDIR /workspace
EOF

docker build -f Dockerfile.java -t judge-java:latest .

# JavaScript judge image
cat > Dockerfile.javascript << EOF
FROM node:18-alpine
RUN adduser -D -s /bin/sh judge
USER judge
WORKDIR /workspace
EOF

docker build -f Dockerfile.javascript -t judge-javascript:latest .

# Go judge image
cat > Dockerfile.go << EOF
FROM golang:1.21-alpine
RUN adduser -D -s /bin/sh judge
USER judge
WORKDIR /workspace
EOF

docker build -f Dockerfile.go -t judge-go:latest .

echo "Judge images built successfully!"

# Clean up
rm -f Dockerfile.*
