FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg fonts-liberation && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --chown=node:node . .
USER node
RUN node turbo.mjs prepare
ENV TURBO_RENDER=true
ENV NODE_ENV=production
EXPOSE 3000
CMD ["node","server.mjs"]
