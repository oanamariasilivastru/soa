FROM node:22-alpine AS build
WORKDIR /app
COPY shared ./shared
COPY mfe-appointments/package.json mfe-appointments/package-lock.json ./mfe-appointments/
RUN cd mfe-appointments && npm ci
COPY mfe-appointments ./mfe-appointments
RUN cd mfe-appointments && npm run build

FROM nginx:stable-alpine
COPY nginx-static.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/mfe-appointments/dist /usr/share/nginx/html
