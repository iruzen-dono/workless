# The code step's sandbox: a Node `vm` context behind an HTTP door, in a
# container that has no route anywhere (the compose network is `internal`),
# a read-only root, no capabilities and hard resource caps. The vm alone is
# not a boundary — this image, run this way, is.
FROM node:22-alpine

WORKDIR /app

COPY --chown=node:node server.cjs runner.cjs ./

USER node

EXPOSE 3000

HEALTHCHECK --interval=15s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1:3000/health || exit 1

CMD ["node", "server.cjs"]
