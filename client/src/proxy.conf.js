const PROXY_CONFIG = [
  {  context: [
      "/application/",
      "/assets/",
      "/cam/",
      "/motion/",
      "/onvif/",
      "/user/",
      "/utils/",
      "/recording/",
      "/wifiUtils/",
      "/cloudProxy/",
      "/ptz/",
      "/audio/",
      "/login/",
      "/dc/",
      "/cua/",
      "/error"
    ],
    target: "http://localhost:8080/",
    ws: true,
    changeOrigin: false,
    secure: false
  }
]

module.exports = PROXY_CONFIG;
