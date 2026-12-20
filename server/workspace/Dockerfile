# Minimal per-user USaD workspace image.
# One container + one 100 MiB ext4 volume is created per normal account;
# admin accounts never receive a container.
FROM alpine:3.20

RUN adduser -D -u 1000 -G users workspace \
 && mkdir -p /workspace \
 && chown 1000:1000 /workspace \
 && chmod 0750 /workspace

USER 1000:1000
WORKDIR /workspace

# The container stays idle; the backend performs file operations with docker exec.
CMD ["tail", "-f", "/dev/null"]
