/// <reference lib="webworker" />

import {timer} from "rxjs";
import {VideoFeeder} from "src/app/video/video-feeder";

let videoFeeder!: VideoFeeder;
let videoWriter!: WritableStreamDefaultWriter<VideoFrame>;

addEventListener('message', ({data}) => {
  if (data.url) {
    console.log("video url received: " + data.url);
    let h264HardwareDecoding = "false";
    if (data.h264HardwareDecoding)
      h264HardwareDecoding = data.h264HardwareDecoding;

    if (typeof VideoDecoder !== 'undefined') {
      videoFeeder = new VideoFeeder(data.url, h264HardwareDecoding, data.certBase64, videoWriter)
      const url: string = data.url;
      if (url.startsWith("http"))
        videoFeeder.setUpWebTransportConnection();
      else
        videoFeeder.setUpWebsocketConnection();
      videoFeeder.setupDecoder();
    } else {
      let sub = timer(1000).subscribe(() => {
        sub.unsubscribe();
        postMessage({warningMessage: "VideoDecoder is not supported on this browser"})
      });
    }
  } else if (data.close && videoFeeder) {
    videoFeeder.close()
  } else {
    videoWriter = data.getWriter();
  }
});
