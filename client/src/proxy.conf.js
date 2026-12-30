const PROXY_CONFIG = [
  {
    context: ["/audio"],
    target: "http://localhost:8080",
    ws: true,
    changeOrigin: true,
    secure: false
  },
  {
    context: [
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
      "/login/",
      "/dc/",
      "/cua/",
      "/error"
    ],
    target: "http://localhost:8080/",
    ws: false,
    changeOrigin: false,
    secure: false
  }
];

module.exports = PROXY_CONFIG;
