FROM eclipse-temurin:21-jre-jammy AS java

FROM node:24-bookworm-slim

COPY --from=java /opt/java/openjdk /opt/java/openjdk

WORKDIR /app

ENV NODE_ENV=production \
    AMBIENTE_PROCESSO=producao \
    APP_PORT=8080 \
    APP_HOST=0.0.0.0 \
    JAVA_HOME=/opt/java/openjdk \
    PATH="/opt/java/openjdk/bin:${PATH}" \
    RELATORIO_JAR=/app/MonitOre-Relatorios.jar

COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY MonitOre-Relatorios.jar ./
COPY app.js ./
COPY src ./src
COPY public ./public

EXPOSE 8080

CMD ["node", "app.js"]
