
const { default: TelegramBot } = require("node-telegram-bot-api");
const express = require("express");
const cartoons = require("./cartoons");
const path = require("path");
const fs = require("fs");

const token = process.env.TOKEN;
const baseUrl = process.env.WEBHOOK_URL?.replace(/\/$/, "");

if (!token || !baseUrl) {
    throw new Error("TOKEN yoki WEBHOOK_URL topilmadi!");
}

const bot = new TelegramBot(token);
const app = express();

app.use(express.json());

const sentVideos = {};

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
    if (req.query.token !== token) {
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
        await bot.setWebHook(`${baseUrl}/webhook?token=${encodeURIComponent(token)}`);
        console.log("Telegram Webhook muvaffaqiyatli ulandi!");
    } catch (error) {
        console.log("Webhook xatosi:", error.message);
    }
});
