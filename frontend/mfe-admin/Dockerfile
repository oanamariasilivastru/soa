FROM node:22-alpine AS build
WORKDIR /app
COPY shared ./shared
COPY mfe-admin/package.json mfe-admin/package-lock.json ./mfe-admin/
RUN cd mfe-admin && npm ci
COPY mfe-admin ./mfe-admin
RUN cd mfe-admin && npm run build

FROM nginx:stable-alpine
COPY nginx-static.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/mfe-admin/dist /usr/share/nginx/html
