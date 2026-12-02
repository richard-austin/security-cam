package com.securitycam.mediaserverutils

interface IClientStream {
    void put(byte[] pkt)

    void close()

    void putAudio(byte[] pkt)
}
