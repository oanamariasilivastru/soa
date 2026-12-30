FROM node:22-alpine AS build
WORKDIR /app
COPY shared ./shared
COPY shell/package.json shell/package-lock.json ./shell/
RUN cd shell && npm ci
COPY shell ./shell
RUN cd shell && npm run build

FROM nginx:stable-alpine
COPY nginx-static.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/shell/dist /usr/share/nginx/html
