#!/bin/bash

# Create and install the self signed security certificate and key for the site.
# Note that WebTransport and HTTP3/QUIC will not work with a self signed certificate and will require
# a trusted certificate from LetsEncrypt or similar.
cd /etc/security-cam/ || exit
openssl req -x509 -newkey rsa:4096 -keyout security-cam.key -out security-cam.crt -nodes -days 2000 -subj "/C=US/ST=Denial/L=Springfield/O=Dis/CN=www.example.com"
mv security-cam.key security-cam.crt /etc/nginx || exit
chown root:ssl-certs /etc/nginx/security-cam.key /etc/nginx/security-cam.crt || exit
chmod 750 /etc/nginx/security-cam.key /etc/nginx/security-cam.crt
