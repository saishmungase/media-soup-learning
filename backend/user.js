
export default class User{

    userId;
    sendTransport;
    receiveTransport;
    producer;
    consumer;

    constructor(socketId){
        this.userId = socketId
        this.sendTransport = null;
        this.receiveTransport = null;
        this.producer = new Map();
        this.consumer = new Map();
    }

}