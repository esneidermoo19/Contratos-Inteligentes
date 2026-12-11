# Build context: the REPOSITORY ROOT (the site imports ../abi and ../config).
# Coolify: base directory "/", Dockerfile location "/web/Dockerfile", port 80.
FROM node:22-alpine AS build
WORKDIR /app
COPY abi ./abi
COPY config ./config
COPY web/package.json web/package-lock.json ./web/
RUN cd web && npm ci --no-audit --no-fund
COPY web ./web
# 1 = show "Conectar MetaMask" and the transaction forms (Sepolia only); 0 = read-only site.
# Permissions are enforced by the contracts' roles, not by the UI.
ARG VITE_ACCIONES=1
ENV VITE_ACCIONES=$VITE_ACCIONES
RUN cd web && npm run build

FROM nginx:1.27-alpine
COPY web/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/web/dist /usr/share/nginx/html
EXPOSE 80
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://127.0.0.1/salud || exit 1
