FROM alpine:3.20

# asterisk-srtp provides res_srtp, required for WebRTC (DTLS-SRTP) media.
RUN apk add --no-cache asterisk asterisk-srtp

COPY asterisk.conf logger.conf modules.conf /etc/asterisk/
COPY entrypoint.sh /entrypoint.sh
COPY genconf.sh /usr/local/bin/genconf.sh
COPY cnx-reload.sh /usr/local/bin/cnx-reload

# Strip Windows line endings in case the repo was checked out on Windows, and create empty
# configs for core subsystems the Alpine package ships without (avoids startup errors).
RUN sed -i 's/\r$//' /entrypoint.sh /usr/local/bin/genconf.sh /usr/local/bin/cnx-reload /etc/asterisk/*.conf \
 && chmod +x /entrypoint.sh /usr/local/bin/genconf.sh /usr/local/bin/cnx-reload \
 && for f in cdr cel features acl udptl pjproject ccss indications stasis manager; do touch /etc/asterisk/$f.conf; done

ENTRYPOINT ["/entrypoint.sh"]
