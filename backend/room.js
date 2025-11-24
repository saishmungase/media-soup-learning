import User from "./user.js";

export class Room{
    router;
    users;
    constructor(creator, router){ 
        this.router = router;
        this.users = new Map();
        this.users[creator] = new User(creator)
    }

    getCapabilities(userId){
        const capabilities = this.router.rtpCapabilities;
        if(!capabilities){
            return null;
        }
        return capabilities;
    }

    async createTransport(userId){
        const user = this.users[userId];

        if(!user){
            return null;
        }

        const sendTransport = await router.createWebRtcTransport({
          listenIps: [{ ip: '127.0.0.1' }],
          enableUdp: true,
          enableTcp: true,
          preferUdp: true,
        });

        const receiveTransport = await router.createWebRtcTransport({
          listenIps: [{ ip: '127.0.0.1' }],
          enableUdp: true,
          enableTcp: true,
          preferUdp: true,
        });

        user.sendTransport = sendTransport;
        user.receiveTransport = receiveTransport;

        const sendingData = {
            id: user.sendTransport.id,
            iceParameters: user.sendTransport.iceParameters,
            iceCandidates: user.sendTransport.iceCandidates,
            dtlsParameters: user.sendTransport.dtlsParameters,
        }

        const receivingData = {
            id: user.receiveTransport.id,
            iceParameters: user.receiveTransport.iceParameters,
            iceCandidates: user.receiveTransport.iceCandidates,
            dtlsParameters: user.receiveTransport.dtlsParameters,
        }

        return {
            send : sendingData, 
            receive : receivingData
        };
    }

    async transportConnection(userId, dtlsParameters){

        const user = this.users[userId]
        if(!user){
            return {
                status : "failure"
            };
        }

        await user.sendTransport.connect({ dtlsParameters });
        await user.receiveTransport.connect({ dtlsParameters });
        return {
            status : "sucess"
        }
    }

    async produceMedia(userId, kind, rtpParameters){
        const user = this.users[userId]

        if(!user){
            return{
                status : "fail",
                message : "user does not exist"
            }
        }

        const producer = await user.sendTransport.producte({ kind, rtpParameters });
        user.producer.set(producer.id) = producer;

        return {
            status : "success",
            message : "Producer Being Set Successfully",
            data : {
              producerId: producer.id,
              kind: producer.kind,
            }
        }
    }

    async consumeMedia(userId, producerId, rtpCapabilities){
        const user = this.users[userId]
        if(!user){
            return {
                status : "fail",
                message : "User Does not exist"
            }
        }
        if (!this.router.canConsume({ producerId, rtpCapabilities })) {
            console.error('Cannot consume');
            return {
                status : 'fail',
                message : "Cannot Consume"
            }
        }

        const consumer = await user.receiveTransport.consume({
            producerId,
            rtpCapabilities,
            paused: true,
        });

        user.consumer.set(consumer.id) = consumer;

        return {
            status : "success",
            data : {
                id: consumer.id,
                producerId: consumer.producerId,
                kind: consumer.kind,
                rtpParameters: consumer.rtpParameters,
            }
        }
    }

    async consumerResume(userId, consumerId){
        const user = this.users[userId]
        if(!user){
            return {
                status : "fail",
                message : "User Does not Exist"
            }
        }
        const consumer = user.consumer.get(consumerId)

        await consumer.resume()

        return {
            status : "success",
            message : "No You Can Receive MEDIA "
        }
    }
}