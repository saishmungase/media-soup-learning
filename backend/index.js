// server.js
const express = require('express');
const http = require('http');
const socketIO = require('socket.io');
const cors = require('cors');
const mediasoup = require('mediasoup');

const app = express();
app.use(cors()); // Allow React client to connect
const server = http.createServer(app);
// GOOD 👍
const io = socketIO(server, {
  cors: {
    origin: 'http://localhost:5173', // <-- FIX: No trailing slash
    methods: ["GET", "POST"]
  }
});

let worker;
let router;
let transports = {}; // Store transports by id
let producers = {}; // Store producers by id
let consumers = {}; // Store consumers by id

// --- 1. CREATE MEDIASOUP WORKER & ROUTER (At Startup) ---
const startMediasoup = async () => {
  worker = await mediasoup.createWorker({
    logLevel: 'warn',
  });

  worker.on('died', () => {
    console.error('mediasoup worker died, exiting in 2s');
    setTimeout(() => process.exit(1), 2000);
  });

  const mediaCodecs = [
    {
      kind: 'audio',
      mimeType: 'audio/opus',
      clockRate: 48000,
      channels: 2,
    },
    {
      kind: 'video',
      mimeType: 'video/VP8',
      clockRate: 90000,
      parameters: {
        'x-google-start-bitrate': 1000,
      },
    },
  ];

  router = await worker.createRouter({ mediaCodecs });
  console.log('Mediasoup Router created');
};

startMediasoup();

// --- 2. HANDLE SOCKET.IO CONNECTIONS (Signaling) ---
io.on('connection', (socket) => {
  console.log('New client connected:', socket.id);

// --- 2a. Tell client the Router's capabilities ---
  socket.on('getRouterRtpCapabilities', (data, callback) => {
    console.log('Sending router capabilities to', socket.id);
    callback(router.rtpCapabilities);
  });

  // --- 2b. Client wants to create a transport ---
  socket.on('createWebRtcTransport', async (data, callback) => {
    try {
      // This is the "pipe"
      const transport = await router.createWebRtcTransport({
        listenIps: [{ ip: '127.0.0.1' }],
        enableUdp: true,
        enableTcp: true,
        preferUdp: true,
      });

      transports[transport.id] = transport; // Store it
      console.log('Created transport:', transport.id);

      // Send transport params back to client
      callback({
        id: transport.id,
        iceParameters: transport.iceParameters,
        iceCandidates: transport.iceCandidates,
        dtlsParameters: transport.dtlsParameters,
      });

    } catch (err) {
      console.error('Error creating transport:', err);
      callback({ error: err.message });
    }
  });

  // --- 2c. Client is ready to connect the transport ---
  socket.on('connectTransport', async ({ transportId, dtlsParameters }, callback) => {
    const transport = transports[transportId];
    if (!transport) {
      console.error('Transport not found:', transportId);
      return callback({ error: 'Transport not found' });
    }
    
    console.log('Connecting transport:', transportId);
    await transport.connect({ dtlsParameters });
    callback();
  });

  // --- 2d. Client wants to produce (send media) ---
  socket.on('produce', async ({ transportId, kind, rtpParameters }, callback) => {
    const transport = transports[transportId];
    
    if (!transport) {
      console.error('Transport not found for produce:', transportId);
      return callback({ error: 'Transport not found' });
    }

    const producer = await transport.produce({
      kind,
      rtpParameters,
    });

    producers[producer.id] = producer; // Store it
    console.log('Created producer:', producer.id);

    // --- IMPORTANT: Tell all OTHER clients that a new producer is here ---
    socket.broadcast.emit('new-producer', {
      producerId: producer.id,
      kind: producer.kind,
    });

    // Send producer id back to this client
    callback({ id: producer.id });
  });

  // --- 2e. Client wants to consume (receive media) ---
  socket.on('consume', async ({ transportId, producerId, rtpCapabilities }, callback) => {
    const transport = transports[transportId];
    if (!transport) {
      console.error('Transport not found for consume:', transportId);
      return callback({ error: 'Transport not found' });
    }
    
    if (!router.canConsume({ producerId, rtpCapabilities })) {
      console.error('Cannot consume');
      return callback({ error: 'Cannot consume' });
    }

    try {
      const consumer = await transport.consume({
        producerId,
        rtpCapabilities,
        paused: true, // Start paused
      });

      consumers[consumer.id] = consumer; // Store it
      console.log('Created consumer:', consumer.id);

      // Send consumer params back to client
      callback({
        id: consumer.id,
        producerId: consumer.producerId,
        kind: consumer.kind,
        rtpParameters: consumer.rtpParameters,
      });
    } catch (err) {
      console.error('Error creating consumer:', err);
      callback({ error: err.message });
    }
  });

  // --- 2f. Client is ready to resume the consumer ---
  socket.on('consumer-resume', async ({ consumerId }, callback) => {
    const consumer = consumers[consumerId];
    if (!consumer) {
      console.error('Consumer not found for resume:', consumerId);
      return callback({ error: 'Consumer not found' });
    }

    console.log('Resuming consumer:', consumerId);
    await consumer.resume();
    callback(); // <-- Tell the client we're done
  });

  socket.on('disconnect', () => {
    console.log('Client disconnected:', socket.id);
    // TODO: Clean up transports, producers, consumers for this socket
  });
});

server.listen(4000, () => {
  console.log('Server listening on http://localhost:4000');
});