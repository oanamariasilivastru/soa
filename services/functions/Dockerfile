FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json ./
COPY src ./src
RUN npm run build && npm prune --omit=dev

# Official Azure Functions runtime (the same host that runs in Azure), Node.js 22 worker.
FROM mcr.microsoft.com/azure-functions/node:4-node22
ENV AzureWebJobsScriptRoot=/home/site/wwwroot \
    AzureFunctionsJobHost__Logging__Console__IsEnabled=true \
    FUNCTIONS_WORKER_RUNTIME=node
WORKDIR /home/site/wwwroot
COPY host.json package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist

# Start the host only once RabbitMQ is reachable (see the script for why).
COPY wait-for-rabbitmq.sh /usr/local/bin/wait-for-rabbitmq
RUN sed -i 's/\r$//' /usr/local/bin/wait-for-rabbitmq && chmod +x /usr/local/bin/wait-for-rabbitmq
CMD ["/usr/local/bin/wait-for-rabbitmq", "/opt/startup/start_nonappservice.sh"]
