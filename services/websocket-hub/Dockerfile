FROM node:18-alpine

WORKDIR /app

# Copy root package files for workspaces
COPY package*.json ./
COPY shared/ ./shared/

# Copy service package files
COPY services/websocket-hub/package*.json ./services/websocket-hub/

# Install ALL dependencies (including dev dependencies for building)
RUN npm ci

# Copy service source code
COPY services/websocket-hub/ ./services/websocket-hub/

# Generate Prisma client
RUN npx prisma generate --schema=shared/prisma/schema.prisma

# Build shared library first
WORKDIR /app/shared/lib
RUN npm run build

# Build the service
WORKDIR /app/services/websocket-hub
RUN npm run build

# Remove dev dependencies to reduce image size
WORKDIR /app
RUN npm prune --omit=dev

# Set working directory to the service for running
WORKDIR /app/services/websocket-hub

EXPOSE 3005

CMD ["npm", "start"]