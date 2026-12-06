FROM debian:bookworm-slim
ENV DEBIAN_FRONTEND=noninteractive
RUN apt-get update && apt-get install -y --no-install-recommends icecast2 python3 ca-certificates \
    && rm -rf /var/lib/apt/lists/* \
    && useradd --system --user-group --home-dir /tmp --no-create-home radio \
    && mkdir -p /var/log/icecast2 \
    && chown -R radio:radio /var/log/icecast2
COPY entrypoint.py /usr/local/bin/masjiomar-icecast.py
USER radio
EXPOSE 8000
ENTRYPOINT ["python3", "/usr/local/bin/masjiomar-icecast.py"]
