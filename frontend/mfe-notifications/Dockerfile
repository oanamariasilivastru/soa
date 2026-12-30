FROM node:22-alpine AS build
WORKDIR /app
COPY shared ./shared
COPY mfe-notifications/package.json mfe-notifications/package-lock.json ./mfe-notifications/
RUN cd mfe-notifications && npm ci
COPY mfe-notifications ./mfe-notifications
RUN cd mfe-notifications && npm run build

FROM nginx:stable-alpine
COPY nginx-static.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/mfe-notifications/dist /usr/share/nginx/html
