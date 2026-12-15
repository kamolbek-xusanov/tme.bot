require("dotenv").config();

const { default: TelegramBot } = require("node-telegram-bot-api");
const express = require("express");
const cartoons = require("./cartoons");
const path = require("path");
const fs = require("fs");
const connectDB = require("./config/db");
const Movie = require("./models/Movie");

const token = process.env.TOKEN;
const baseUrl = process.env.WEBHOOK_URL?.replace(/\/$/, "");

if (!token || !baseUrl) {
    throw new Error("TOKEN yoki WEBHOOK_URL topilmadi!");
}

const bot = new TelegramBot(token);
const app = express();

app.use(express.json());

const sentVideos = {};

const adminId = Number(process.env.ADMIN_ID);

const addMovieState = {};


bot.onText(/^\/add(?:@\w+)?$/, (msg) => {
    const userId = msg.from.id;
    const chatId = msg.chat.id;

    if (userId !== adminId) {
        return bot.sendMessage(
            chatId,
            "⛔ Sizda kino qo‘shish huquqi yo‘q!"
        );
    }

    if (msg.chat.type !== "private") {
        return bot.sendMessage(
            chatId,
            "Iltimos, bu buyruqni bot bilan shaxsiy chatda ishlating."
        );
    }

    addMovieState[userId] = {
        step: "name",
        movie: {}
    };

    bot.sendMessage(chatId, "🎬 Kino yoki multfilm nomini kiriting:");
});



// START
bot.onText(/\/start/, (msg) => {
    const keyboard = [];

    for (let i = 0; i < cartoons.length; i += 2) {
        keyboard.push(
            cartoons.slice(i, i + 2).map(cartoon => ({
                text: cartoon.name,
                callback_data: `cartoon_${cartoon.id}`
            }))
        );
    }

    keyboard.push([
        { text: "❌ Yopish", callback_data: "close" }
    ]);

    bot.sendMessage(msg.chat.id, "🎬 Multfilmlardan birini tanlang:", {
        reply_markup: {
            inline_keyboard: keyboard
        }
    });
});


bot.on("message", async (msg) => {
    if (!msg.from) return;

    const userId = msg.from.id;
    const chatId = msg.chat.id;
    const state = addMovieState[userId];

    if (!state) return;

    if (msg.text === "/cancel") {
        delete addMovieState[userId];
        return bot.sendMessage(chatId, "❌ Kino qo‘shish bekor qilindi.");
    }

    if (msg.text?.startsWith("/")) return;

    try {
        // 1. KINO NOMI
        if (state.step === "name") {
            if (!msg.text || msg.text.startsWith("/")) {
                return bot.sendMessage(chatId, "Kino nomini matn ko‘rinishida kiriting.");
            }

            state.movie.name = msg.text.trim();
            state.step = "year";

            return bot.sendMessage(chatId, "📅 Kino chiqarilgan yilini kiriting:");
        }

        // 2. YIL
        if (state.step === "year") {
            const year = Number(msg.text);

            if (!Number.isInteger(year) || year < 1888 || year > new Date().getFullYear() + 5) {
                return bot.sendMessage(chatId, "❌ Yil noto‘g‘ri. Masalan: 2024");
            }

            state.movie.year = year;
            state.step = "rating";

            return bot.sendMessage(chatId, "⭐ Reytingni kiriting (0–10):");
        }

        // 3. REYTING
        if (state.step === "rating") {
            const rating = Number(msg.text);

            if (Number.isNaN(rating) || rating < 0 || rating > 10) {
                return bot.sendMessage(chatId, "❌ Reyting 0 dan 10 gacha bo‘lishi kerak.");
            }

            state.movie.rating = rating;
            state.step = "description";

            return bot.sendMessage(chatId, "📝 Kino haqida qisqacha tavsif yozing:");
        }

        // 4. TAVSIF
        if (state.step === "description") {
            if (!msg.text || !msg.text.trim()) {
                return bot.sendMessage(chatId, "Tavsifni matn ko‘rinishida yuboring.");
            }

            state.movie.description = msg.text.trim();
            state.step = "video";

            return bot.sendMessage(
                chatId,
                "🎥 Endi kino yoki multfilm videosini yuboring.\n\n/cancel — bekor qilish"
            );
        }

        // 5. VIDEO
        if (state.step === "video") {
            if (!msg.video) {
                return bot.sendMessage(chatId, "❌ Iltimos, videoni Telegram orqali yuboring.");
            }

            state.movie.video = msg.video.file_id;

            const newMovie = await Movie.create(state.movie);

            delete addMovieState[userId];

            return bot.sendMessage(
                chatId,
                `✅ Kino muvaffaqiyatli saqlandi!\n\n` +
                `🎬 Nomi: ${newMovie.name}\n` +
                `📅 Yili: ${newMovie.year}\n` +
                `⭐ Reyting: ${newMovie.rating}/10\n\n` +
                `MongoDB'ga saqlandi.`
            );
        }

    } catch (error) {
        console.log("Kino saqlash xatosi:", error.message);

        delete addMovieState[userId];

        bot.sendMessage(
            chatId,
            "❌ Kino saqlashda xatolik yuz berdi. Qaytadan /add yuboring."
        );
    }
});


// CALLBACK QUERY
bot.on("callback_query", async (query) => {
    const data = query.data;
    const chatId = query.message.chat.id;
    const messageId = query.message.message_id;

    try {
        if (data === "close") {
            const key = `${chatId}_${messageId}`;

            if (sentVideos[key]) {
                await bot.deleteMessage(chatId, sentVideos[key]);
                delete sentVideos[key];
            }

            await bot.deleteMessage(chatId, messageId);

            await bot.answerCallbackQuery(query.id, {
                text: "Video va ma'lumot o'chirildi!"
            });

            return;
        }

        if (data === "back_cartoon") {
            const keyboard = [];

            for (let i = 0; i < cartoons.length; i += 2) {
                keyboard.push(
                    cartoons.slice(i, i + 2).map(cartoon => ({
                        text: cartoon.name,
                        callback_data: `cartoon_${cartoon.id}`
                    }))
                );
            }

            keyboard.push([
                { text: "❌ Yopish", callback_data: "close" }
            ]);

            await bot.editMessageText(
                "🎬 Multfilmlardan birini tanlang:",
                {
                    chat_id: chatId,
                    message_id: messageId,
                    reply_markup: {
                        inline_keyboard: keyboard
                    }
                }
            );
        }

        else if (data.startsWith("cartoon_")) {
            const cartoonId = Number(data.split("_")[1]);
            const cartoon = cartoons.find(item => item.id === cartoonId);

            if (!cartoon) return;

            const buttons = cartoon.parts.map(part => [{
                text: part.name,
                callback_data: `part_${cartoon.id}_${part.id}`
            }]);

            buttons.push(
                [{ text: "⬅️ Orqaga", callback_data: "back_cartoon" }],
                [{ text: "❌ Yopish", callback_data: "close" }]
            );

            await bot.editMessageText(
                "🎬 Qismlardan birini tanlang:",
                {
                    chat_id: chatId,
                    message_id: messageId,
                    reply_markup: {
                        inline_keyboard: buttons
                    }
                }
            );
        }

        else if (data.startsWith("part_")) {
            const ids = data.split("_");
            const cartoonId = Number(ids[1]);
            const partId = Number(ids[2]);

            const cartoon = cartoons.find(item => item.id === cartoonId);
            const part = cartoon?.parts.find(item => item.id === partId);

            if (!part) return;

            await bot.editMessageText(
                `🎬 ${part.name}\n\n` +
                `📅 Yili: ${part.year}\n` +
                `⭐ Reyting: ${part.rating}/10\n\n` +
                `📝 Tavsif: ${part.description}`,
                {
                    chat_id: chatId,
                    message_id: messageId,
                    reply_markup: {
                        inline_keyboard: [
                            [{
                                text: "⬅️ Orqaga",
                                callback_data: `cartoon_${cartoonId}`
                            }],
                            [{
                                text: "❌ Yopish",
                                callback_data: "close"
                            }]
                        ]
                    }
                }
            );

            const key = `${chatId}_${messageId}`;

            bot.sendVideo(chatId, part.video)
                .then(videoMsg => {
                    sentVideos[key] = videoMsg.message_id;
                    console.log("Video yuborildi!");
                })
                .catch(error => {
                    console.log("Video yuborishda xato:", error.message);
                });
        }

        await bot.answerCallbackQuery(query.id);

    } catch (error) {
        console.log("Callback xatosi:", error.message);
    }
});

// CHANNEL POST - VIDEO ID AVTOMATIK SAQLASH
bot.on("channel_post", (msg) => {
    if (!msg.video) return;

    const caption = msg.caption?.trim();

    if (!caption) {
        console.log("Video caption yozilmagan!");
        return;
    }

    const cartoon = cartoons.find(item =>
        item.parts.some(part => part.name === caption)
    );

    if (!cartoon) {
        console.log("Bunday multfilm qismi topilmadi:", caption);
        return;
    }

    const part = cartoon.parts.find(item => item.name === caption);
    const fileId = msg.video.file_id;

    const filePath = path.join(__dirname, "cartoons.js");
    let content = fs.readFileSync(filePath, "utf8");

    const escapedName = caption.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

    const pattern = new RegExp(
        `(\\{\\s*id:\\s*${part.id},\\s*name:\\s*"${escapedName}"[\\s\\S]*?video:\\s*)"[^"]*"`
    );

    if (!pattern.test(content)) {
        console.log("Video maydoni topilmadi!");
        return;
    }

    content = content.replace(pattern, `$1"${fileId}"`);

    fs.writeFileSync(filePath, content, "utf8");

    part.video = fileId;

    console.log(`${caption} video ID avtomatik saqlandi!`);
});

// HELP
bot.onText(/\/help/, (msg) => {
    bot.sendMessage(
        msg.chat.id,
        `🎬 Multfilm va Kinolar botiga xush kelibsiz! 🍿

Sevimli multfilm va kinolaringizni tanlang, qiziqarli sarguzashtlardan bahramand bo‘ling!

✨ Yoqimli tomosha! ❤️`
    );
});

// WEBHOOK
app.post("/webhook", (req, res) => {
    console.log("Telegram update keldi:", req.body);

    if (req.query.token !== token) {
        console.log("Webhook token xato!");
        return res.sendStatus(403);
    }

    bot.processUpdate(req.body);
    res.sendStatus(200);
});

// SERVER
const PORT = process.env.PORT || 3000;

app.listen(PORT, async () => {
    console.log(`Cartoon Bot server ${PORT}-portda ishlayapti!`);

    try {
        // MongoDB ulanishi
        await connectDB();

        // Telegram Webhook
        await bot.setWebhook(
            `${baseUrl}/webhook?token=${encodeURIComponent(token)}`
        );

        console.log("Telegram Webhook muvaffaqiyatli ulandi!");

        const webhookInfo = await bot.getWebHookInfo();

        console.log("WEBHOOK HOLATI:", webhookInfo);

    } catch (error) {
        console.log("Server ishga tushirish xatosi:", error.message);
    }
});
