## Development
Pre built .deb files for deployment on a Raspberry pi 4 are available in the Releases section.
The requirements to build the project yourself are detailed below: -
#### Platform for Development
* Ubuntu 26.04 (Resolute Raccoon), or Debian with dpkg version 1.22.06 or later version.
* Open JDK version 25
* git 2.53.0 or later version.

#### The project uses the following SDK's/package managers:-
* Angular CLI: 22.3.0 or greater
* Node: 25.6.0
* Package Manager: npm 11.14.1
* openjdk version "25.0.5.1" 2026-11-17
* Gradle 9.9.1
* Python 3.12.3

*To perform a Gradle build, only openjdk and git need to be installed as the
other tools are specified as plugins in Gradle. The project structure
should be a git repository, as the version number generation uses information from
git about the repo.
To do further development work on the project, you may
need to install some or all of these tools.*

Using other versions may cause build issues in some cases.

### Set up build environment
The project should build on most linux machines with a bash shell, dpkg, openjdk 21 and git installed. 

*openjdk 25 must be installed on the build machine.*
```
git clone git@github.com:richard-austin/security-cam.git
cd security-cam
```
* Ensure that the directories /var/security-cam and /etc/security-cam exist and are owned by the user running the application.
* Copy the script processmotionrecordings.sh from security-cam/xtrn-scripts-and-config to /etc/security-cam.
* Create the keys for config file password encryption (see below).
```bash
cd /etc/security-cam/
# Generate private key
openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 -pkeyopt rsa_keygen_pubexp:65537 | openssl pkcs8 -topk8 -nocrypt -outform der > /etc/security-cam/id_rsa
# Generate the public key from the private key
openssl pkey -pubout -inform der -outform der -in /etc/security-cam/id_rsa -out /etc/security-cam/id_rsa.pub
```
To enable using WebTransport streams in development, create certificate and key files, and certHashBase64.txt.
* Copy the file generatesCertsForDev.sh from security-cam/xtrn-scripts-and-config to your home directory, ensure it is 
set as executable, and run it.
```bash
# Create the certificates and certHashBase64.txt files to enable using WebTransport streams in development
./generatesCertsForDev.sh
```

The certHashBase64 file is read by the browser in development mode and verifies
the self-signed certificate as safe to use.

[The development certificate, in line with the requirements for WebTransport, has a validity period of just 10 days.
When the certificate has expired you will need to re-run the generatesCertsForDev.sh script again.

]()NOTE: In a production set up, a proper trusted certificate must be used.

### Run in development mode

In one bash terminal

```bash
./gradlew server:bootRun
```

And in a second terminal
```bash
./gradlew client:bootRun
```
Connect a browser to localhost:4200 to run the application.

To use the WebTransport live streams in development mode, a bash64 certificate hash must be passed to the browser.


### Build for deployment to Raspberry pi

```
./gradlew buildDebFile 
```
This will create a deb file with a name of the form security-cam_*VERSION*-*nn*-*ID-dirty*_arm64.deb
Where:-
* *VERSION* is the most recent git repo tag
* *nn* Is the number of commits since the last git tag (not present if no commits since last tag.)
* *ID* The last git commit ID (not present if no commits since last tag.)
* *dirty* "dirty" is included in the name if there were uncommitted changes to the source code when built.

When the build completes navigate to where the .deb file was created:-
```
cd xtrn-scripts-and-config/deb-file-creation
```
scp the .deb file to the Raspberry pi
## Installation on the Raspberry pi
The Raspberry pi should be running Ubuntu 26.04 (Resolute Raccoon) OS.
```
sudo apt update
sudo apt upgrade 
```
(restart if advised to after upgrade)

Navigate to where the .deb file is located
<pre>
sudo apt install ./<i>deb_file_name</i>.deb
</pre>
* Wait for installation to complete.
* The Tomcat web server will take 1 - 2 minutes to start
  the application.
  * <i>If this is the first installation on the Raspberry pi..</i>
      * Make a note of the product key (a few lines up).
      ```
        Example: -
        Product key: U9iO-H45E-1IIU-J743
      ```
        This will be required if you use the Cloud Service to connect
        to the NVR, otherwise it is not required.
* **Only do this if you want to replace the default site certificate with a personalised (but  still untrusted) one!**
     * <i>Generate the site certificate.</i>
        ```
        cd /etc/security-cam
        sudo ./install-cert.sh
        ```
        Fill in the details it requests (don't put in any information you are not happy with being publicly visible, for
        example you may want to put in a fake email address etc.)
        <br><br>
        Restart nginx to use the new certificate.
        ```
        sudo systemctl restart nginx
        ```
## Using trusted certificates (live deployment)
If you are using a trusted certificate, you will be able to use WebTransport if you carry out some patches to the default
configuration set up. You will need to set nginx and the WebTransport configuration files to use the trusted certificate.

This example is for LetsEncrypt certs. You will need to put the following files (edited for your domain name and cert provider) 
in the home directory of the raspberry pi, then run the script file as root after any installation from the deb file. 

### application.properties
```properties
spring.application.name=server
spring.jpa.properties.hibernate.globally_quoted_identifiers=false

# spring.datasource.url=jdbc:h2:mem:registration_02;DB_CLOSE_DELAY=-1;DB_CLOSE_ON_EXIT=FALSE
spring.datasource.url= jdbc:h2:/var/security-cam/db/prodDb;LOCK_TIMEOUT=10000;DB_CLOSE_ON_EXIT=FALSE
spring.datasource.username=sa
spring.datasource.password=
################### Hibernate Configuration ##########################
spring.jpa.show-sql=false
spring.jpa.hibernate.ddl-auto=update

spring-security.enabled=true

# spring.autoconfigure.exclude[0]=org.springframework.boot.autoconfigure.security.servlet.SecurityAutoConfiguration
# spring.autoconfigure.exclude[1]=org.springframework.boot.actuate.autoconfigure.security.servlet.ManagementWebSecurityAutoConfiguration

app.camerasHomeDirectory=/var/security-cam
app.appHomeDirectory=/etc/security-cam
app.recordingsHomeDirectory=/var/security-cam
app.myipFileLocation=/var/security-cam/myip
app.logFileName=/var/log/security-cam/security-cam.log
app.logLevel=INFO

app.motion.configDir=/var/security-cam/motion/conf.d
app.motion.maskFileDir=/var/security-cam/motion
app.motion.recordingDir=/var/security-cam

app.camAdminHostPort=8446

cloudproxy.enabled=false
cloudproxy.productKeyPath= /etc/security-cam/prodKey
cloudproxy.cloudActiveMQUrl= ssl://ip.of.activemq.for.cloud.if.used.otherwise.localhost:61617?socket.verifyHostName=false
cloudproxy.activeMQInitQueue= INIT
cloudproxy.webServerForCloudProxyHost= localhost
cloudproxy.webServerForCloudProxyPort= 443
cloudproxy.logFileName=/var/log/security-cam/cloud-proxy.log
cloudproxy.logLevel= INFO

mail.smtp.configFile= /var/security-cam/smtp.json

nvrwebserver.port=443

webtransport4j.ssl.key.path=/var/security-cam/privkey.pem
webtransport4j.ssl.cert.path=/var/security-cam/fullchain.pem
webtransport4j.ssl.hot_reload.enabled=true
webtransport4j.ssl.hot_reload.interval_secs=5
webtransport4j.server.port=8089
webtransport4j.allowed-origins=yourdomain.com

spring.main.banner-mode=log
spring.web.error.include-stacktrace=always

```

### http3-localhost.conf
```conf
server {
    # TCP (HTTP/1.1 & HTTP/2) + UDP (HTTP/3) on 443
    listen 443 ssl;
    listen [::]:443 ssl;
    http2 on;

    listen 443 quic reuseport;
    listen [::]:443 quic reuseport;

    server_name myapp.test localhost;

    ssl_certificate /etc/letsencrypt/live/yourdomain.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/yourdomain.com/privkey.pem;
    ssl_session_cache shared:SSL:1m;
    ssl_session_timeout 5m;
    ssl_ciphers HIGH:!aNULL:!MD5;
    ssl_prefer_server_ciphers on;

    ssl_protocols       TLSv1.2 TLSv1.3;

    # Advertise HTTP/3 on port 443 to browsers
    add_header Alt-Svc 'h3=":443"; ma=86400' always;

    location / {
        proxy_pass http://127.0.0.1:8080;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header X-Forwarded-Port $server_port;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_buffering off;
    }
}

# Redirect all HTTP traffic to HTTPS
server {
    listen 80;
    listen [::]:80;
    server_name yourdomain.com https://yourdomain.com;

    return 301 https://$host$request_uri;
}

```

This is the script file to run, it requires that application.properties and http3-localhost.conf are beside it in the
home directory of the raspberry pi.  Ensure it is executable and run it as root after any installation or reinstallation.  

### configureCertsAfterInstall.sh
```bash
#!/bin/bash

cp application.properties /var/lib/tomcat11/webapps/ROOT/WEB-INF/classes/
chown tomcat:tomcat /var/lib/tomcat11/webapps/ROOT/WEB-INF/classes/application.properties

cp http3-localhost.conf /etc/nginx/conf.d/
chown root:root /etc/nginx/conf.d/http3-localhost.conf

```

## Java ONVIF (Open Network Video Interface Forum)
* ONVIF modules

  There are two modules in the security project which provide the onvif functionality (camera discovery and PTZ functions).
  These are onvif-ws-client and onvif-java. They are not separate programs but together form a dependency of the server module.
  When the server project is built, these will be built beforehand if their generated code is not up to date.


ONVIF is a community to standardize communication between IP-based security products (like cameras).

This project aims to improve https://github.com/milg0/onvif-java-lib.<br>
I've tried to convince its author to use to my code but it seems we have different objectives: my goal is to create a project that focus on the funny part of the development of an ONVIF application, **keeping the interaction with the WS as simple as possible** and delege that annoying part to Apache CXF in order to not waste the developer time in writing (and MAINTAINING) code that interacts with ONVIF web services.<br>
My wish is to help other developers willing to contribute to an enterprise-level Java library for ONVIF devices.

### Rebuilding WS stubs


If you need to change the list of managed WSDLs (in onvif/onvif-ws-tests/src/main/resources/wsdl) and thus you need to regenerate the WS Java stubs using the [Apache CXF codegen maven plugin](http://cxf.apache.org/docs/maven-cxf-codegen-plugin-wsdl-to-java.html), you need to go through the following steps:
1. **Download Onvif WSDLs** to onvif/onvif-ws-tests/src/main/resources/wsdl appending the version before the .wsdl suffix.
   For example, from main dir (onvif) use you can run the following shell command:<br>
   ```wget http://www.onvif.org/onvif/ver10/device/wsdl/devicemgmt.wsdl onvif-ws-client/src/main/resources/wsdl/devicemgmt_2.5.wsdl ```
1. **Add required url-rewriting rules (if needed)** to onvif/onvif-ws-tests/src/main/resources/wsdl/jax-ws-catalog.xml
1. **Run the class generation command**: ```./gradlew onvif-java:clean onvif-java:build```
1. To see how to properly add a new ONVIF service to OnvifDevice look into OnvifDevice.init()

