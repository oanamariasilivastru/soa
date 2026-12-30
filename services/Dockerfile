FROM node:22-alpine AS manifests
ARG SERVICE
WORKDIR /app
COPY package.json package-lock.json ./
COPY shared/package.json ./shared/
COPY ${SERVICE}/package.json ./${SERVICE}/

FROM manifests AS build
RUN npm ci --include-workspace-root -w shared -w ${SERVICE}
COPY tsconfig.base.json ./
COPY shared ./shared
COPY ${SERVICE}/tsconfig.json ./${SERVICE}/
COPY ${SERVICE}/src ./${SERVICE}/src
RUN npm run build -w ${SERVICE}

FROM manifests
ARG PORT
ENV NODE_ENV=production NODE_OPTIONS=--enable-source-maps
RUN npm ci --omit=dev -w shared -w ${SERVICE} && npm cache clean --force
COPY --from=build /app/shared/dist ./shared/dist
COPY --from=build /app/${SERVICE}/dist ./${SERVICE}/dist
WORKDIR /app/${SERVICE}
USER node
EXPOSE ${PORT}
CMD ["node", "dist/index.js"]
