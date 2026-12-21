FROM node:24-bookworm
COPY --chown=node:node volumes/ /workspace/
RUN mkdir -p /run/apibond && chown node:node /run/apibond /workspace && python3 --version && git --version
COPY loopback.mjs /opt/loopback.mjs
ENV PATH="/home/node/.local/bin:${PATH}"
USER node
WORKDIR /workspace
CMD ["node", "/opt/loopback.mjs"]
