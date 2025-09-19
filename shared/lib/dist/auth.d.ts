import { Request, Response, NextFunction } from 'express';
export interface AuthUser {
    id: string;
    email: string;
    username: string;
    role: 'USER' | 'ADMIN';
}
export declare const hashPassword: (password: string) => Promise<string>;
export declare const comparePassword: (password: string, hashedPassword: string) => Promise<boolean>;
export declare const generateToken: (user: AuthUser) => string;
export declare const verifyToken: (token: string) => AuthUser | null;
export declare const authenticateUser: (req: Request & {
    user?: AuthUser;
}, res: Response, next: NextFunction) => Response<any, Record<string, any>> | undefined;
export declare const requireAdmin: (req: Request & {
    user?: AuthUser;
}, res: Response, next: NextFunction) => Response<any, Record<string, any>> | undefined;
