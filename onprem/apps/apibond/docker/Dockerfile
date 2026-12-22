FROM node:24-bookworm
COPY --chown=node:node volumes/ /run/apibond/
RUN chown node:node /run/apibond
COPY relay.mjs /opt/relay.mjs
COPY --from=clauding-lib gateway.js /opt/gateway.js
USER node
CMD ["node", "/opt/relay.mjs"]
