FROM node:20-alpine

WORKDIR /app

# Prisma's schema engine links against OpenSSL, which the alpine image drops.
RUN apk add --no-cache openssl

COPY package.json package-lock.json* ./
RUN npm install

COPY prisma ./prisma
RUN npx prisma generate

COPY tsconfig.json .eslintrc.json ./
COPY src ./src

EXPOSE 3000
CMD ["npm", "run", "dev"]
