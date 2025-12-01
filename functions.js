const { Int32, Double } = require("mongodb");

class Functions {
    /**
     * Создает новый договор и обновляет соответствующие помещение
     *
     * @async
     * @function createAgreement
     * @param {object} db - Референс базы данных
     * @param {object} data - Информация о договоре
     * @param {number} data.room_no
     * @param {number} data.renter_no
     * @param {Date} data.date_start
     * @param {Date} data.date_end
     * @throws {Error} При пересечении дат
     */
    static async createAgreement(db, data) {
        const session = db.client.startSession();

        try {
            await session.withTransaction(async () => {

                const { room_no, renter_no, date_start, date_end } = data;

                const conflict = await db.collection("agreements").findOne({
                    room_no: room_no,
                    $expr: {
                        $and: [
                            { $lte: ["$date_start", date_end] },
                            { $lte: [date_start, "$date_end"] }
                        ]
                    }
                }, { session });

                if (conflict) {
                    throw new Error(
                        `Date overlap for room ${room_no} with agreement ${conflict.agreement_no}`
                    );
                }

                const last = await db.collection("agreements")
                    .find({}, { session })
                    .sort({ agreement_no: -1 })
                    .limit(1)
                    .toArray();

                const agreement_no = last.length ? last[0].agreement_no + 1 : 1;

                await db.collection("agreements").insertOne({
                    agreement_no,
                    room_no,
                    renter_no,
                    date_start,
                    date_end
                }, { session });

                const now = new Date();
                const active =
                    date_start <= now &&
                    now <= date_end;

                if (active) {
                    await db.collection("rooms").updateOne(
                        { room_no },
                        { $set: { is_rented: true } },
                        { session }
                    );
                }
            });

        } finally {
            await session.endSession();
        }
    }
    
    static async totalPrice(db, id) {
        const result = await db.collection("renters").aggregate([
            {
                $match: {
                    renter_no: id
                }
            },
            {
                $project: {
                    _id: 0,
                    renter_no: 1,
                    name: 1,
                    address: 1
                }
            }
        ]).toArray();

        return result;
    }

    static async totalPrice(db) {
        const result = await db.collection("agreements").aggregate([
            {
                $lookup: {
                    from: "rooms",
                    localField: "room_no",
                    foreignField: "room_no",
                    as: "room_info"
                }
            },
            {
                $unwind: "$room_info"
            },
            {
                $match: {
                    date_end: {
                        $ne: null
                    }
                }
            },
            {
                $addFields: {
                    total_price: {
                        $multiply: [
                            {
                                $divide: [
                                    { $subtract: ["$date_end", "$date_start"] },
                                    1000 * 60 * 60 * 24
                                ]
                            },
                            "$room_info.price"
                        ]
                    }
                }
            },
            {
                $group: {
                    _id: "$room_info.room_no",
                    address: { $first: "$room_info.address" },
                    amount: { $sum: "$total_price" }
                }
            },
            {
                $project: {
                    _id: 0,
                    room_no: "$_id",
                    address: 1,
                    amount: { $round: ["$amount", 2] }
                }
            }
        ]).toArray();

        return result;
    }

    static async free_rooms(db, date_s, date_e) {
        const date_start = new Date(date_s);
        const date_end = new Date(date_e);

        const result = await db.collection("rooms").aggregate([
            {
                $lookup: {
                    from: "agreements",
                    localField: "room_no",
                    foreignField: "room_no",
                    as: "agreements"
                }
            },   
            {
                $match: {
                    $expr: {
                        $not: {
                            $anyElementTrue: {
                                $map: {
                                    input: "$agreements",
                                    as: "ag",
                                    in: {
                                        $and: [
                                            { $lte: ["$$ag.date_start", date_end] },
                                            { $lte: [date_start, "$$ag.date_end"] }
                                        ]
                                    }
                                }
                            }
                        }
                    }
                }
            },
            {
                $project: {
                    _id: 0,
                    room_no: 1,
                    address: 1,
                    square: 1,
                    price: 1
                }
            }
        ]).toArray();

        return result;
    }

    /**
     * Выводит итоговый доход каждого помещения в соответствии с договором.
     * Агрегация проводится на основе операторов MongoDB ($lookup, $dateDiff, $group).
     *
     * @async
     * @param {import("mongodb").Db} db - Подключение к базе данных
     * @returns {Promise<Array<{room_no: number, address: string, income: number}>>}
     *          Массив объектов содержащих номер помещения, адрес и доход.
     */
    static async calculateTotalIncome(db) {
        const result = await db.collection("agreements").aggregate([
            {
                $lookup: {
                    from: "rooms",
                    localField: "room_no",
                    foreignField: "room_no",
                    as: "room"
                }
            },
            { $unwind: "$room" },

            {
                $match: { date_end: { $ne: null } }
            },

            {
                $addFields: {
                    days: {
                        $dateDiff: {
                            startDate: "$date_start",
                            endDate: "$date_end",
                            unit: "day"
                        }
                    }
                }
            },

            {
                $addFields: {
                    income: { $multiply: ["$days", "$room.price"] }
                }
            },

            {
                $group: {
                    _id: "$room_no",
                    address: { $first: "$room.address" },
                    income: { $sum: "$income" }
                }
            },

            {
                $project: {
                    _id: 0,
                    room_no: "$_id",
                    address: 1,
                    income: { $round: ["$income", 2] }
                }
            }
        ]).toArray();

        return result;
    }

    /**
     * Создает новый договор аренды
     *
     * @param {object} db - Подключение к базе данных
     * @param {object} params - Параметры договора
     * @param {number} params.room_no - Номер помещения
     * @param {number} params.renter_no - Номер Рентора
     * @param {Date} params.date_start - Начало действия договора
     * @param {Date} params.date_end - Конец действия договора
     * @returns {Promise<object>} Созданный договор
     */
    static async createAgreement(db, { room_no, renter_no, date_start, date_end }) {

        const rooms = db.collection("rooms");
        const agreements = db.collection("agreements");

        if (!(date_start instanceof Date) || !(date_end instanceof Date)) {
            throw new Error("date_start and date_end must be Date objects");
        }
        if (date_start >= date_end) {
            throw new Error("date_start must be before date_end");
        }

        const room = await rooms.findOne({ room_no: new Int32(room_no) });
        if (!room) {
            throw new Error(`Room ${room_no} does not exist`);
        }

        const overlap = await agreements.findOne({
            room_no: new Int32(room_no),
            $expr: {
                $and: [
                    { $lt: ["$date_start", date_end] },
                    { $gt: ["$date_end", date_start] }
                ]
            }
        });

        if (overlap) {
            throw new Error("Room already rented during this period");
        }

        const last = await agreements.find().sort({ agreement_no: -1 }).limit(1).toArray();
        const agreement_no = last.length ? last[0].agreement_no + 1 : 1;

        const newAgreement = {
            agreement_no: new Int32(agreement_no),
            room_no: new Int32(room_no),
            renter_no: new Int32(renter_no),
            date_start,
            date_end
        };

        await agreements.insertOne(newAgreement);

        const now = new Date();
        const isActiveNow = now >= date_start && now <= date_end;

        await rooms.updateOne(
            { room_no: new Int32(room_no) },
            { $set: { is_rented: isActiveNow } }
        );

        return newAgreement;
    }

    /**
     * Добавляет новое свойство документу room с помощью $addToSet.
     *
     * @async
     * @function addFeatureToRoom
     * @param {object} db - Объект базы данных
     * @param {number} roomNo - Номер комнаты для обновления
     * @param {string} feature - Название свойства для добавления
     * @returns {Promise<object>} Результат операции
     *
     * @example
     * await Functions.addFeatureToRoom(db, 5, "parking");
     */
    static async addFeatureToRoom(db, roomNo, feature) {
        return await db.collection("rooms").updateOne(
            { room_no: roomNo },
            {
                $addToSet: { features: feature }
            }
        );
    }

    /**
     * Находит все помещения свободные в следующем месце
     * Помещение считается свободным если если не указывается в договорах
     *
     * @async
     * @function getRoomsFreeNextMonth
     * @param {object} db - Объект базы данных.
     * @returns {Promise<Array>} Список свободных помещений.
     */
    static async getRoomsFreeNextMonth(db) {
        const today = new Date();

        const nextMonthStart = new Date(today.getFullYear(), today.getMonth() + 1, 1);

        const nextMonthEnd = new Date(today.getFullYear(), today.getMonth() + 2, 1);

        const result = await db.collection("rooms").aggregate([
            {
                $lookup: {
                    from: "agreements",
                    localField: "room_no",
                    foreignField: "room_no",
                    as: "agreements"
                }
            },
            {
                $match: {
                    $expr: {
                        $not: {
                            $anyElementTrue: {
                                $map: {
                                    input: "$agreements",
                                    as: "ag",
                                    in: {
                                        $and: [
                                            { $lt: ["$$ag.date_start", nextMonthEnd] },
                                            { $gt: ["$$ag.date_end", nextMonthStart] }
                                        ]
                                    }
                                }
                            }
                        }
                    }
                }
            },
            {
                $project: {
                    _id: 0,
                    room_no: 1,
                    address: 1,
                    square: 1,
                    price: 1,
                    status: 1
                }
            }
        ]).toArray();

        return result;
    }
}

module.exports = Functions;