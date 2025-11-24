// src/App.js
import React, { useEffect, useRef } from 'react';
import { io } from 'socket.io-client';
import { Device } from 'mediasoup-client';

function App() {
  // Refs to hold mediasoup objects and video elements
  const socketRef = useRef();
  const deviceRef = useRef();
  const sendTransportRef = useRef();
  const recvTransportRef = useRef();
  const localVideoRef = useRef();
  const remoteVideoContainerRef = useRef();
  
  // Store remote producer IDs to avoid duplicates
  const remoteProducers = useRef(new Map());

  useEffect(() => {
    // --- 1. Connect to Socket.IO (Signaling) ---
    socketRef.current = io('http://localhost:4000'); // Your server URL

    // --- 2. Listen for 'new-producer' from server ---
    socketRef.current.on('new-producer', async ({ producerId, kind }) => {
      if (remoteProducers.current.has(producerId)) return; // Already consuming
      
      console.log('New producer found:', producerId, kind);
      remoteProducers.current.set(producerId, true); // Mark as being consumed
      
      // We have a new producer, let's consume it
      // --- 6. Consume ---
      const { id, rtpParameters } = await socketRequest('consume', {
        transportId: recvTransportRef.current.id,
        producerId,
        rtpCapabilities: deviceRef.current.rtpCapabilities,
      });
      
      const consumer = await recvTransportRef.current.consume({
        id,
        producerId,
        kind,
        rtpParameters,
      });
      
      const stream = new MediaStream();
      stream.addTrack(consumer.track);
      
      // Add video element
      const video = document.createElement('video');
      video.srcObject = stream;
      video.autoplay = true;
      video.playsInline = true;
      video.setAttribute('data-producer-id', producerId);
      remoteVideoContainerRef.current.appendChild(video);

      // --- 7. Resume the consumer (client-side) ---
      // Tell server to resume this consumer
      socketRequest('consumer-resume', { consumerId: consumer.id });
    });

    // Handle user disconnects (simplified)
    socketRef.current.on('producer-closed', ({ producerId }) => {
      console.log('Producer closed:', producerId);
      remoteProducers.current.delete(producerId);
      const videoElement = document.querySelector(`[data-producer-id="${producerId}"]`);
      if (videoElement) {
        videoElement.remove();
      }
    });

    joinRoom();
  }, []);

  // Helper function to send requests to socket and get a response
  const socketRequest = (type, data = {}) => {
    return new Promise((resolve, reject) => {
      socketRef.current.emit(type, data, (response) => {
        if (response && response.error) {
          reject(response.error);
        } else {
          resolve(response);
        }
      });
    });
  };

  const joinRoom = async () => {
    try {
      // --- 3. Get Router Capabilities ---
      const rtpCapabilities = await socketRequest('getRouterRtpCapabilities');

      // --- 4. Load Device ---
      const device = new Device();
      await device.load({ routerRtpCapabilities: rtpCapabilities });
      deviceRef.current = device;

      // --- 5. Create Transports (Send & Recv) ---
      await createSendTransport();
      await createRecvTransport();
      
      console.log('Joined room!');

    } catch (err) {
      console.error('Error joining room:', err);
    }
  };
  
  const createSendTransport = async () => {
    const params = await socketRequest('createWebRtcTransport');
    const transport = deviceRef.current.createSendTransport(params);

    // 'connect' event (DTLS handshake)
    transport.on('connect', ({ dtlsParameters }, callback, errback) => {
      socketRequest('connectTransport', {
        transportId: transport.id,
        dtlsParameters,
      })
      .then(callback)
      .catch(errback);
    });

    // 'produce' event (sending media)
    transport.on('produce', async ({ kind, rtpParameters }, callback, errback) => {
      try {
        const { id } = await socketRequest('produce', {
          transportId: transport.id,
          kind,
          rtpParameters,
        });
        callback({ id }); // Tell mediasoup-client the producer id
      } catch (err) {
        errback(err);
      }
    });

    sendTransportRef.current = transport;
  };

  const createRecvTransport = async () => {
    const params = await socketRequest('createWebRtcTransport');
    const transport = deviceRef.current.createRecvTransport(params);

    // 'connect' event (DTLS handshake)
    transport.on('connect', ({ dtlsParameters }, callback, errback) => {
      socketRequest('connectTransport', {
        transportId: transport.id,
        dtlsParameters,
      })
      .then(callback)
      .catch(errback);
    });
    
    recvTransportRef.current = transport;
  };


  const startVideo = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true });
      const track = stream.getVideoTracks()[0];
      
      localVideoRef.current.srcObject = stream;

      // --- 6. Produce ---
      await sendTransportRef.current.produce({ track });

    } catch (err) {
      console.error('Error starting video:', err);
    }
  };

  return (
    <div className="App">
      <h1>Mediasoup "Vibe Check"</h1>
      <button onClick={startVideo}>Start Video</button>
      <div style={{ display: 'flex' }}>
        <div>
          <h2>My Video</h2>
          <video 
            ref={localVideoRef} 
            autoPlay 
            playsInline 
            muted 
            style={{ width: '300px', border: '1px solid black' }} 
          />
        </div>
        <div>
          <h2>Remote Videos</h2>
          <div 
            ref={remoteVideoContainerRef} 
            style={{ display: 'flex', flexWrap: 'wrap' }}
          >
            {/* Remote videos will be added here */}
          </div>
        </div>
      </div>
    </div>
  );
}

export default App;