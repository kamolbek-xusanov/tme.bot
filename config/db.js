const dns = require("dns");
dns.setServers(["8.8.8.8", "8.8.4.4"]);
const mongoose = require("mongoose");
require("dotenv").config()

const connectDB = async () => {
    try {
        await mongoose.connect(process.env.MONGODB_URI);
        console.log("MongoDB muvaffaqiyatli ulandi!");
    } catch (error) {
        console.log("MongoDB ulanish xatosi:", error.message);
        process.exit(1);
    }
};

module.exports = connectDB;
