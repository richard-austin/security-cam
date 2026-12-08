#!/bin/bash

export VERSION
VERSION=$(< ../../server/src/main/resources/version.txt)

mkdir -p security-cam_"${VERSION}"_arm64/etc/security-cam

cp ../processmotionrecordings.sh \
  ../productKeyGen/generateProductKey.jar ../productKeyGen/publicKey \
  ../productKeyGen/productKeyGen.sh \
  ../../server/src/main/resources/version.txt \
 security-cam_"${VERSION}"_arm64/etc/security-cam

mkdir -p security-cam_"${VERSION}"_arm64/etc/security-cam/wifi-setup-service &&
cp ../../wifi-setup-service/*.py security-cam_"${VERSION}"_arm64/etc/security-cam/wifi-setup-service
cp ../../wifi-setup-service/requirements.txt security-cam_"${VERSION}"_arm64/etc/security-cam/wifi-setup-service
cp ../install-cert.sh security-cam_"${VERSION}"_arm64/etc/security-cam

mkdir -p security-cam_"${VERSION}"_arm64/lib/systemd/system
cp ../wifimanagement.service  security-cam_"${VERSION}"_arm64/lib/systemd/system

mkdir -p security-cam_"${VERSION}"_arm64/DEBIAN
cp preinst postinst prerm postrm security-cam_"${VERSION}"_arm64/DEBIAN

mkdir -p security-cam_"${VERSION}"_arm64/var/security-cam/recording-pids
mkdir -p security-cam_"${VERSION}"_arm64/var/security-cam/motion/conf.d

mkdir -p security-cam_"${VERSION}"_arm64/var/security-cam/ftp

# Create recording file location for up top 50 streams
for ((i = 1 ; i < 51 ; i++ )); do mkdir -p security-cam_"${VERSION}"_arm64/var/security-cam/rec"$i"; done

mkdir -p security-cam_"${VERSION}"_arm64/var/log/security-cam
mkdir -p security-cam_"${VERSION}"_arm64/var/log/camera-recordings-service
mkdir -p security-cam_"${VERSION}"_arm64/var/log/low-latency-media-server

mkdir -p security-cam_"${VERSION}"_arm64/var/log/motion
mkdir -p security-cam_"${VERSION}"_arm64/var/log/wifimgr

mkdir -p security-cam_"${VERSION}"_arm64/tmp

mkdir -p security-cam_"${VERSION}"_arm64/lib/systemd/system/
mkdir -p security-cam_"${VERSION}"_arm64/etc/udev/rules.d
mkdir -p security-cam_"${VERSION}"_arm64/etc/systemd/system/tomcat11.service.d

cp -r ../motion/motion.conf ../nginx/nginx.conf ../nginx/http3-localhost.conf ../chrony.conf security-cam_"${VERSION}"_arm64/tmp
cp ../apache-tomcat-11/conf/server.xml ../apache-tomcat-11/conf/tomcat-users.xml security-cam_"${VERSION}"_arm64/tmp
cp ../apache-tomcat-11/conf/override.conf security-cam_"${VERSION}"_arm64/etc/systemd/system/tomcat11.service.d
cp ../../server/build/libs/server-0.0.1.war security-cam_"${VERSION}"_arm64/tmp
cp ../../initialAdmin/dist/cua.war  security-cam_"${VERSION}"_arm64/tmp

cp ../99-vcio.rules security-cam_"${VERSION}"_arm64/etc/udev/rules.d  # To set permissions of /dev/vcio to enable measure_temp to work for tomcat

cat << EOF > security-cam_"${VERSION}"_arm64/DEBIAN/control
Package: security-cam
Version: $VERSION
Architecture: arm64
Maintainer: Richard Austin <richard.david.austin@gmail.com>
Description: A security camera system accessed through a secure web based interface.
Depends: openjdk-25-jre-headless (>=25.0.0), openjdk-25-jre-headless (<< 25.9.9),
 tomcat11 (>=11.0.0), tomcat11 (<= 12.0.0),
 tomcat11-admin (>=11.0.0), tomcat11-admin (<= 11.99.99),
 motion (>=4.6), motion(<<5.0.0-0),
 curl (>=8.5.0), curl(<<9.0.0),
 nginx (>=1.28.0), nginx(<=1.28.99),
 libraspberrypi-bin, chrony,
 network-manager (>= 1.46.0), network-manager (<< 2.0.0),
 moreutils,
 python3-pip, python3-venv
EOF

dpkg-deb --build --root-owner-group security-cam_"${VERSION}"_arm64
