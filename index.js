const { default: TelegramBot } = require("node-telegram-bot-api");
const cartoons = require("./cartoons");
const path = require("path");
const fs = require("fs");

const token = process.env.TOKEN;

const bot = new TelegramBot(token, {
    polling: true
});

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


const sentVideos = {};

bot.on("callback_query", async (query) => {
    const data = query.data;
    const chatId = query.message.chat.id;
    const messageId = query.message.message_id;


    if (data === "close") {
        const key = `${chatId}_${messageId}`;

        if (sentVideos[key]) {
            await bot.deleteMessage(chatId, sentVideos[key]);
            delete sentVideos[key];
        }

        await bot.deleteMessage(chatId, messageId);

        bot.answerCallbackQuery(query.id, {
            text: "Video va ma'lumot o'chirildi!"
        });

        return;
    }

    if (data === "back_cartoon") {
        bot.editMessageText("🎬 Multfilmlardan birini tanlang:", {
            chat_id: chatId,
            message_id: messageId,
            reply_markup: {
                inline_keyboard: [
                    ...cartoons.map(cartoon => [{
                        text: cartoon.name,
                        callback_data: `cartoon_${cartoon.id}`
                    }]),
                    [{ text: "❌ Yopish", callback_data: "close" }]
                ]
            }
        });
    }
    else if (data.startsWith("cartoon_")) {
        const cartoonId = Number(data.split("_")[1]);
        const cartoon = cartoons.find(item => item.id === cartoonId);

        const buttons = cartoon.parts.map(part => [{
            text: part.name,
            callback_data: `part_${cartoon.id}_${part.id}`
        }]);

        buttons.push(
            [{ text: "⬅️ Orqaga", callback_data: "back_cartoon" }],
            [{ text: "❌ Yopish", callback_data: "close" }]
        );

        bot.editMessageText("🎬 Qismlardan birini tanlang:", {
            chat_id: chatId,
            message_id: messageId,
            reply_markup: {
                inline_keyboard: buttons
            }
        });
    } else if (data.startsWith("part_")) {
        const ids = data.split("_");
        const cartoonId = Number(ids[1]);
        const partId = Number(ids[2]);

        const cartoon = cartoons.find(item => item.id === cartoonId);
        const part = cartoon.parts.find(item => item.id === partId);

        bot.editMessageText(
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

    bot.answerCallbackQuery(query.id);
});

bot.on("polling_error", (error) => {
    console.log(error.message);
    console.log(error.response?.body);
});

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


bot.onText(/\/help/, (msg) => {
    bot.sendMessage(
        msg.chat.id,
        `🎬 Multfilm va Kinolar botiga xush kelibsiz! 🍿

Sevimli multfilm va kinolaringizni tanlang, qiziqarli sarguzashtlardan bahramand bo‘ling!

✨ Yoqimli tomosha! ❤️`
    );
});


console.log("Cartoon Bot ishga tushdi!");