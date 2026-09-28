FROM redis:8.6.7-alpine@sha256:ac2da09bc822f325a9f68f533120b86fa39c1b8db46b3aa7c1bbea7fdfd4fcba
RUN mkdir -p /usr/local/etc/redis && chmod 755 /usr/local/etc/redis
COPY --chmod=644 --chown=redis:redis redis.conf /usr/local/etc/redis/redis.conf
COPY --chmod=644 entrypoint.sh /usr/local/bin/cache-entrypoint.sh
COPY --chmod=644 healthcheck.sh /usr/local/bin/cache-healthcheck.sh
ENTRYPOINT ["/bin/sh", "/usr/local/bin/cache-entrypoint.sh"]
HEALTHCHECK --interval=10s --timeout=3s --start-period=10s --retries=3 CMD ["/bin/sh", "/usr/local/bin/cache-healthcheck.sh"]
