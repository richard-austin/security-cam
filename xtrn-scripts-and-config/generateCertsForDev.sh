#!/bin/bash

openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1   -keyout /var/security-cam/key.pem -out /var/security-cam/cert.pem -days 10 -nodes   -subj "/CN=localhost" -addext "subjectAltName=DNS:localhost,IP:127.0.0.1"

openssl x509 -in /var/security-cam/cert.pem -outform der | openssl dgst -sha256 -binary | base64 > /var/security-cam/certHashBase64.txt
