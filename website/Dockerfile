# Built from the repo root (docker build -f website/Dockerfile .): the site shows
# PRIVACY.md and the store screenshots, so there is only one copy of each.
FROM node:22-alpine AS build
WORKDIR /repo/website
COPY website/package*.json ./
RUN npm ci
COPY PRIVACY.md /repo/
COPY docs/store/screenshots /repo/docs/store/screenshots
COPY website ./
RUN npm run build

# nginx behind the shared Caddy on the VPS
FROM nginx:alpine
COPY website/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /repo/website/dist /usr/share/nginx/html
