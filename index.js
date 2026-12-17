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

// ADMINLAR: .env dagi ADMIN_ID va ikkinchi akkaunt
const adminIds = [Number(process.env.ADMIN_ID), 8817582178];

const addMovieState = {};


const adminStates = {};


// /edit UCHUN PASTKI TUGMALAR
const CANCEL_BUTTON = "❌ Bekor qilish";

const editButtons = {
    "🎬 Nomi": "name",
    "📅 Yili": "year",
    "⭐ Reytingi": "rating",
    "📝 Tavsifi": "description",
    "🎥 Videosi": "video"
};

const editKeyboard = {
    keyboard: [
        ["🎬 Nomi", "📅 Yili"],
        ["⭐ Reytingi", "📝 Tavsifi"],
        ["🎥 Videosi"],
        [CANCEL_BUTTON]
    ],
    resize_keyboard: true
};

// Pastki tugmalarni yashirish
const hideKeyboard = { reply_markup: { remove_keyboard: true } };


bot.onText(/\/start/, async (msg) => {
    const chatId = msg.chat.id;

    await bot.sendMessage(
        chatId,
        "Assalomu alaykum! 👋\n\nMultfilm yoki kino tanlang:",
        {
            reply_markup: {
                inline_keyboard: [
                    [
                        { text: "🍿 Multfilmlar", callback_data: "category_cartoons" },
                        { text: "🎥 Kinolar", callback_data: "category_movies" }
                    ]
                ]
            }
        }
    );
});

// ADMIN TEKSHIRUVI
function isAdmin(msg) {
    return adminIds.includes(msg.from?.id) && msg.chat.type === "private";
}

// ADMIN BUYRUQLARI UCHUN RUXSAT
function checkAdmin(msg) {
    if (!isAdmin(msg)) {
        bot.sendMessage(
            msg.chat.id,
            "⛔ Bu buyruq faqat admin uchun!"
        );
        return false;
    }

    return true;
}


// 1. KINO QO'SHISH
bot.onText(/^\/add(?:@\w+)?$/, (msg) => {
    if (!checkAdmin(msg)) return;

    adminStates[msg.from.id] = {
        action: "add",
        step: "name",
        movie: {}
    };

    bot.sendMessage(
        msg.chat.id,
        "🎬 Kino yoki multfilm nomini kiriting:\n\n/cancel — bekor qilish",
        hideKeyboard
    );
});


// 2. BARCHA KINOLARNI KO'RISH
bot.onText(/^\/list(?:@\w+)?$/, async (msg) => {
    if (!checkAdmin(msg)) return;

    try {
        const movies = await Movie.find().sort({ createdAt: -1 });

        if (movies.length === 0) {
            return bot.sendMessage(msg.chat.id, "📭 Bazada hozircha kino yo'q.");
        }

        let text = "🎬 BAZADAGI KINOLAR:\n\n";

        // Telegram limiti 4096 belgi, shuning uchun ro'yxat bo'lib yuboriladi
        for (const [index, movie] of movies.entries()) {
            const item =
                `${index + 1}. ${movie.name}\n` +
                `📅 Yil: ${movie.year}\n` +
                `⭐ Reyting: ${movie.rating}/10\n` +
                `🆔 ID: ${movie._id}\n\n`;

            if (text.length + item.length > 4000) {
                await bot.sendMessage(msg.chat.id, text);
                text = "";
            }

            text += item;
        }

        await bot.sendMessage(msg.chat.id, text);

    } catch (error) {
        console.log("List xatosi:", error.message);
        bot.sendMessage(msg.chat.id, "❌ Kinolarni olishda xatolik!");
    }
});


// 3. KINO O'CHIRISH
bot.onText(/^\/delete(?:@\w+)?$/, (msg) => {
    if (!checkAdmin(msg)) return;

    adminStates[msg.from.id] = {
        action: "delete",
        step: "id"
    };

    bot.sendMessage(
        msg.chat.id,
        "🗑 O'chirmoqchi bo'lgan kinoning ID raqamini yuboring.\n\n/cancel — bekor qilish",
        hideKeyboard
    );
});


// 4. KINO TAHRIRLASH
bot.onText(/^\/edit(?:@\w+)?$/, (msg) => {
    if (!checkAdmin(msg)) return;

    adminStates[msg.from.id] = {
        action: "edit",
        step: "id"
    };

    bot.sendMessage(
        msg.chat.id,
        "✏️ Tahrirlamoqchi bo'lgan kinoning ID raqamini yuboring.\n\n/cancel — bekor qilish",
        hideKeyboard
    );
});


// ADMIN XABARLARINI QAYTA ISHLASH
bot.on("message", async (msg) => {
    if (!msg.from || !msg.text && !msg.video) return;

    const userId = msg.from.id;
    const chatId = msg.chat.id;
    const state = adminStates[userId];

    if (!state) return;

    if (!isAdmin(msg)) return;

    // BEKOR QILISH
    if (msg.text === "/cancel" || msg.text === CANCEL_BUTTON) {
        delete adminStates[userId];

        return bot.sendMessage(
            chatId,
            "❌ Amal bekor qilindi.",
            hideKeyboard
        );
    }

    // BOSHQA BUYRUQLARNI QABUL QILMASLIK
    if (msg.text?.startsWith("/")) return;


    try {

        // =========================
        // KINO QO'SHISH
        // =========================

        if (state.action === "add") {

            // NOM
            if (state.step === "name") {
                if (!msg.text?.trim()) {
                    return bot.sendMessage(chatId, "❌ Kino nomini matn ko'rinishida kiriting.");
                }

                state.movie.name = msg.text.trim();
                state.step = "year";

                return bot.sendMessage(chatId, "📅 Kino chiqarilgan yilini kiriting:");
            }

            // YIL
            if (state.step === "year") {
                const year = Number(msg.text);

                if (!Number.isInteger(year) || year < 1888 || year > new Date().getFullYear() + 5) {
                    return bot.sendMessage(chatId, "❌ Yil noto'g'ri. Masalan: 2024");
                }

                state.movie.year = year;
                state.step = "rating";

                return bot.sendMessage(chatId, "⭐ Reytingni kiriting (0–10):");
            }

            // REYTING
            if (state.step === "rating") {
                const rating = Number(msg.text);

                if (!Number.isFinite(rating) || rating < 0 || rating > 10) {
                    return bot.sendMessage(chatId, "❌ Reyting 0 dan 10 gacha bo'lishi kerak.");
                }

                state.movie.rating = rating;
                state.step = "description";

                return bot.sendMessage(chatId, "📝 Kino haqida tavsif yozing:");
            }

            // TAVSIF
            if (state.step === "description") {
                if (!msg.text?.trim()) {
                    return bot.sendMessage(chatId, "❌ Tavsifni matn ko'rinishida yuboring.");
                }

                state.movie.description = msg.text.trim();
                state.step = "video";

                return bot.sendMessage(chatId, "🎥 Endi kino videosini yuboring:");
            }

            // VIDEO
            if (state.step === "video") {
                if (!msg.video) {
                    return bot.sendMessage(chatId, "❌ Iltimos, videoni yuboring.");
                }

                state.movie.video = msg.video.file_id;

                const newMovie = await Movie.create(state.movie);

                delete adminStates[userId];

                return bot.sendMessage(
                    chatId,
                    `✅ Kino muvaffaqiyatli saqlandi!\n\n` +
                    `🎬 Nomi: ${newMovie.name}\n` +
                    `📅 Yili: ${newMovie.year}\n` +
                    `⭐ Reyting: ${newMovie.rating}/10\n` +
                    `🆔 ID: ${newMovie._id}`
                );
            }
        }


        // =========================
        // KINO O'CHIRISH
        // =========================

        if (state.action === "delete") {

            if (state.step === "id") {
                if (!msg.text?.trim()) {
                    return bot.sendMessage(chatId, "❌ Kino ID raqamini matn ko'rinishida yuboring.");
                }

                const deletedMovie = await Movie.findByIdAndDelete(msg.text.trim());

                delete adminStates[userId];

                if (!deletedMovie) {
                    return bot.sendMessage(chatId, "❌ Bunday ID bilan kino topilmadi.");
                }

                return bot.sendMessage(
                    chatId,
                    `✅ Kino o'chirildi!\n\n🎬 ${deletedMovie.name}`
                );
            }
        }


        // =========================
        // KINO TAHRIRLASH
        // =========================

        if (state.action === "edit") {

            // KINO ID
            if (state.step === "id") {
                if (!msg.text?.trim()) {
                    return bot.sendMessage(chatId, "❌ Kino ID raqamini yuboring.");
                }

                const movie = await Movie.findById(msg.text.trim());

                if (!movie) {
                    delete adminStates[userId];

                    return bot.sendMessage(chatId, "❌ Bunday ID bilan kino topilmadi.");
                }

                state.movieId = movie._id.toString();
                state.step = "field";

                return bot.sendMessage(
                    chatId,
                    `🎬 Tanlangan kino: ${movie.name}\n\n` +
                    `Qaysi ma'lumotni o'zgartirmoqchisiz?`,
                    { reply_markup: editKeyboard }
                );
            }

            // QAYSI MAYDONNI TAHRIRLASH
            if (state.step === "field") {
                const field = editButtons[msg.text?.trim()];

                if (!field) {
                    return bot.sendMessage(
                        chatId,
                        "❌ Pastdagi tugmalardan birini tanlang.",
                        { reply_markup: editKeyboard }
                    );
                }

                state.field = field;
                state.step = field === "video" ? "video" : "value";

                if (field === "video") {
                    return bot.sendMessage(chatId, "🎥 Yangi videoni yuboring:", hideKeyboard);
                }

                return bot.sendMessage(
                    chatId,
                    "✏️ Yangi qiymatni yuboring:",
                    hideKeyboard
                );
            }

            // VIDEO TAHRIRLASH
            if (state.step === "video") {
                if (!msg.video) {
                    return bot.sendMessage(chatId, "❌ Iltimos, yangi videoni yuboring.");
                }

                const updatedMovie = await Movie.findByIdAndUpdate(
                    state.movieId,
                    { video: msg.video.file_id },
                    { new: true, runValidators: true }
                );

                delete adminStates[userId];

                return bot.sendMessage(
                    chatId,
                    `✅ Video yangilandi!\n\n🎬 ${updatedMovie.name}`
                );
            }

            // BOSHQA MA'LUMOTLARNI TAHRIRLASH
            if (state.step === "value") {
                let value = msg.text?.trim();

                if (!value) {
                    return bot.sendMessage(chatId, "❌ Yangi qiymatni kiriting.");
                }

                if (state.field === "year") {
                    value = Number(value);

                    if (!Number.isInteger(value) || value < 1888 || value > new Date().getFullYear() + 5) {
                        return bot.sendMessage(chatId, "❌ Yil noto'g'ri.");
                    }
                }

                if (state.field === "rating") {
                    value = Number(value);

                    if (!Number.isFinite(value) || value < 0 || value > 10) {
                        return bot.sendMessage(chatId, "❌ Reyting 0 dan 10 gacha bo'lishi kerak.");
                    }
                }

                const updatedMovie = await Movie.findByIdAndUpdate(
                    state.movieId,
                    { [state.field]: value },
                    { new: true, runValidators: true }
                );

                delete adminStates[userId];

                return bot.sendMessage(
                    chatId,
                    `✅ Kino ma'lumoti yangilandi!\n\n` +
                    `🎬 Nomi: ${updatedMovie.name}\n` +
                    `📅 Yili: ${updatedMovie.year}\n` +
                    `⭐ Reyting: ${updatedMovie.rating}/10`
                );
            }
        }

    } catch (error) {
        console.log("Admin amali xatosi:", error.message);

        delete adminStates[userId];

        return bot.sendMessage(
            chatId,
            "❌ Xatolik yuz berdi. Amal bekor qilindi.",
            hideKeyboard
        );
    }
});



// CALLBACK QUERY

bot.on("callback_query", async (query) => {
    const data = query.data;
    const chatId = query.message.chat.id;
    const messageId = query.message.message_id;

    try {
        // ASOSIY KATEGORIYALAR
        if (data === "category_cartoons") {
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
                { text: "⬅️ Orqaga", callback_data: "back_main" }
            ]);

            await bot.editMessageText(
                "🍿 Multfilmlardan birini tanlang:",
                {
                    chat_id: chatId,
                    message_id: messageId,
                    reply_markup: { inline_keyboard: keyboard }
                }
            );
        }

        // KINOLAR RO'YXATI
        else if (data === "category_movies") {
            const movies = await Movie.find().sort({ createdAt: -1 });

            if (movies.length === 0) {
                await bot.editMessageText(
                    "🎥 Hozircha kinolar mavjud emas.",
                    {
                        chat_id: chatId,
                        message_id: messageId,
                        reply_markup: {
                            inline_keyboard: [
                                [{ text: "⬅️ Orqaga", callback_data: "back_main" }]
                            ]
                        }
                    }
                );
            } else {
                const keyboard = movies.map(movie => [
                    {
                        text: movie.name,
                        callback_data: `movie_${movie._id}`
                    }
                ]);

                keyboard.push([
                    { text: "⬅️ Orqaga", callback_data: "back_main" }
                ]);

                await bot.editMessageText(
                    "🎥 Kinolardan birini tanlang:",
                    {
                        chat_id: chatId,
                        message_id: messageId,
                        reply_markup: { inline_keyboard: keyboard }
                    }
                );
            }
        }

        // ASOSIY MENYUGA QAYTISH
        else if (data === "back_main") {
            await bot.editMessageText(
                "🎬 Multfilm va Kinolar botiga xush kelibsiz!\n\nKerakli bo‘limni tanlang:",
                {
                    chat_id: chatId,
                    message_id: messageId,
                    reply_markup: {
                        inline_keyboard: [
                            [
                                { text: "🍿 Multfilmlar", callback_data: "category_cartoons" },
                                { text: "🎥 Kinolar", callback_data: "category_movies" }
                            ]
                        ]
                    }
                }
            );
        }

        // KINO TANLASH
        else if (data.startsWith("movie_")) {
            const movieId = data.replace("movie_", "");
            const movie = await Movie.findById(movieId);

            if (!movie) {
                await bot.answerCallbackQuery(query.id, {
                    text: "Kino topilmadi!",
                    show_alert: true
                });
                return;
            }

            // Avval video yuboriladi
            const videoMsg = await bot.sendVideo(chatId, movie.video);

            const infoMsg = await bot.sendMessage(
                chatId,
                `🎬 ${movie.name}\n\n` +
                `📅 Yili: ${movie.year}\n` +
                `⭐ Reyting: ${movie.rating}/10\n\n` +
                `📝 Tavsif: ${movie.description}`,
                {
                    reply_markup: {
                        inline_keyboard: [
                            [{ text: "⬅️ Orqaga", callback_data: "category_movies" }],
                            [{ text: "❌ Yopish", callback_data: "close" }]
                        ]
                    }
                }
            );

            sentVideos[`${chatId}_${infoMsg.message_id}`] = videoMsg.message_id;

            sentVideos[`${chatId}_${query.message.message_id + 1}`] = videoMsg.message_id;
        }

        // YOPISH
        else if (data === "close") {
            const key = `${chatId}_${messageId}`;

            if (sentVideos[key]) {
                await bot.deleteMessage(chatId, sentVideos[key]);
                delete sentVideos[key];
            }

            await bot.deleteMessage(chatId, messageId);
        }

        // MULTFILMLAR RO'YXATIGA QAYTISH
        else if (data === "back_cartoon") {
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
                { text: "⬅️ Orqaga", callback_data: "back_main" }
            ]);

            await bot.editMessageText(
                "🍿 Multfilmlardan birini tanlang:",
                {
                    chat_id: chatId,
                    message_id: messageId,
                    reply_markup: { inline_keyboard: keyboard }
                }
            );
        }

        // MULTFILM TANLASH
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
                    reply_markup: { inline_keyboard: buttons }
                }
            );
        }

        // MULTFILM QISMINI TANLASH

        else if (data.startsWith("part_")) {
            const ids = data.split("_");
            const cartoonId = Number(ids[1]);
            const partId = Number(ids[2]);

            const cartoon = cartoons.find(item => item.id === cartoonId);
            const part = cartoon?.parts.find(item => item.id === partId);

            if (!part) {
                await bot.answerCallbackQuery(query.id, {
                    text: "Multfilm topilmadi!",
                    show_alert: true
                });
                return;
            }

            // Avval video yuboriladi
            const videoMsg = await bot.sendVideo(chatId, part.video);

            // Keyin ma'lumot va tugmalar yuboriladi
            const infoMsg = await bot.sendMessage(
                chatId,
                `🎬 ${part.name}\n\n` +
                `📅 Yili: ${part.year}\n` +
                `⭐ Reyting: ${part.rating}/10\n\n` +
                `📝 Tavsif: ${part.description}`,
                {
                    reply_markup: {
                        inline_keyboard: [
                            [
                                {
                                    text: "⬅️ Orqaga",
                                    callback_data: `cartoon_${cartoonId}`
                                }
                            ],
                            [
                                {
                                    text: "❌ Yopish",
                                    callback_data: "close"
                                }
                            ]
                        ]
                    }
                }
            );

            // Video ID ma'lumot xabarining ID'si bilan bog'lanadi
            sentVideos[`${chatId}_${infoMsg.message_id}`] = videoMsg.message_id;

            console.log("Multfilm videosi yuborildi!");
        }


        await bot.answerCallbackQuery(query.id);

    } catch (error) {
        console.log("Callback xatosi:", error.message);

        try {
            await bot.answerCallbackQuery(query.id, {
                text: "Xatolik yuz berdi!",
                show_alert: true
            });
        } catch (callbackError) {
            console.log(callbackError.message);
        }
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