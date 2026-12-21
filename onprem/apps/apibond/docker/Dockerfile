FROM node:24-bookworm
COPY --chown=node:node volumes/ /run/apibond/
RUN chown node:node /run/apibond
COPY relay.mjs /opt/relay.mjs
USER node
CMD ["node", "/opt/relay.mjs"]
