
const mongoose = require("mongoose");

const movieSchema = new mongoose.Schema(
    {
        name: {
            type: String,
            required: true,
            trim: true
        },

        year: {
            type: Number,
            required: true
        },

        rating: {
            type: Number,
            required: true,
            min: 0,
            max: 10
        },

        description: {
            type: String,
            required: true,
            trim: true
        },

        video: {
            type: String,
            required: true
        }
    },
    {
        timestamps: true
    }
);

module.exports = mongoose.model("Movie", movieSchema);