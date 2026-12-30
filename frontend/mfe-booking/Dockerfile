FROM node:22-alpine AS build
WORKDIR /app
COPY shared ./shared
COPY mfe-booking/package.json mfe-booking/package-lock.json ./mfe-booking/
RUN cd mfe-booking && npm ci
COPY mfe-booking ./mfe-booking
RUN cd mfe-booking && npm run build

FROM nginx:stable-alpine
COPY nginx-static.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/mfe-booking/dist /usr/share/nginx/html
