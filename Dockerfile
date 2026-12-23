# Production image for Opticore AI institutional static site (EasyPanel: hospedagem_site-static).
# Serves the validated R5 post-publication archive (SHA-256 verified before extraction).
# Dockerfile.staging remains exclusive to staging/homologation previews.

FROM nginx:stable-alpine@sha256:83cc137be6094da4a311e2882a048eb15d463ff06250f4c05dd611d27468bdce

ARG R5_ARCHIVE=opticoreai-site-1.3.0-pos-publicacao-670168ae.tar.gz
ARG R5_SHA256=58032e30b247721634e8755fa368ebe090c10cfd9ea7bb819bc628d5bd0aed77

COPY deploy/production/nginx.conf /etc/nginx/conf.d/default.conf
COPY deploy/production/releases/${R5_ARCHIVE} /tmp/${R5_ARCHIVE}

RUN echo "${R5_SHA256}  /tmp/${R5_ARCHIVE}" | sha256sum -c - && \
    rm -rf /usr/share/nginx/html/* && \
    tar -xzf "/tmp/${R5_ARCHIVE}" -C /usr/share/nginx/html && \
    rm -f "/tmp/${R5_ARCHIVE}" && \
    nginx -t

EXPOSE 80
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1:80/healthz || exit 1
