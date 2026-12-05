FROM nginx:1.27-alpine

RUN rm -f /etc/nginx/conf.d/default.conf
COPY nginx.conf /etc/nginx/conf.d/default.conf

COPY index.html /usr/share/nginx/html/index.html
COPY assets /usr/share/nginx/html/assets
COPY src /usr/share/nginx/html/src
COPY docker-config.js /usr/share/nginx/html/config.js

EXPOSE 80
