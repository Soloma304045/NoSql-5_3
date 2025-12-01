import express from "express";
import cors from "cors";
import bodyParser from "body-parser";
import { MongoClient } from "mongodb";
import Functions from "../functions.js";

const app = express();
app.use(cors());
app.use(bodyParser.json());
app.use(express.static("public"));

const MONGO_URI = process.env.MONGO_URI || "mongodb://localhost:27017";
const DB_NAME = process.env.DB_NAME || "rent";

let db;
let client;

async function initDb() 
{
    client = new MongoClient(MONGO_URI);
    await client.connect();
    db = client.db(DB_NAME);
    console.log("Connected to MongoDB", MONGO_URI);
}
initDb().catch(err => 
{
    console.error("Cannot connect to MongoDB:", err);
    process.exit(1);
});

/**
 * GET /api/income
 * Возрвщает доход помещений
 */
app.get("/api/income", async (req, res) => 
{
    try 
    {
        const result = await Functions.calculateTotalIncome(db);
        res.json(result);
    } catch (err) 
    {
        console.error(err);
        res.status(500).json({ error: err.message });
    }
});

/**
 * POST /api/agreement
 * Создает договор
 * Body: { room_no, renter_no, date_start, date_end }
 */
app.post("/api/agreement", async (req, res) => 
{
    try 
    {
        const { room_no, renter_no, date_start, date_end } = req.body;
        const ds = new Date(date_start);
        const de = new Date(date_end);
        const created = await Functions.createAgreement(db, { room_no, renter_no, date_start: ds, date_end: de });
        res.status(201).json(created);
    } catch (err) 
    {
        console.error(err);
        res.status(400).json({ error: err.message });
    }
});

/**
 * POST /api/rooms/index
 * Создает составной индекс
 */
app.post("/api/rooms/index", async (req, res) => 
{
    try 
    {
        const name = await Functions.createRoomsIndex(db);
        res.json({ index: name });
    } catch (err) 
    {
        console.error(err);
        res.status(500).json({ error: err.message });
    }
});

/**
 * POST /api/rooms/:roomNo/feature
 * Body: { feature: "parking" }
 */
app.post("/api/rooms/:roomNo/feature", async (req, res) => {
  try {
    const roomNo = Number(req.params.roomNo);
    const { feature } = req.body;
    const result = await Functions.addFeatureToRoom(db, roomNo, feature);
    res.json(result);
  } catch (err) {
    console.error(err);
    res.status(400).json({ error: err.message });
  }
});

/**
 * GET /api/rooms/free-next-month
 */
app.get("/api/rooms/free-next-month", async (req, res) => 
{
    try 
    {
        const result = await Functions.getRoomsFreeNextMonth(db);
        res.json(result);
    } catch (err) 
    {
        console.error(err);
        res.status(500).json({ error: err.message });
    }
});

/**
 * GET /api/rooms 
 */
app.get("/api/rooms", async (req, res) => 
{
    try {
        const rooms = await db.collection("rooms").find().limit(500).toArray();
        res.json(rooms);
} catch (err) 
    {
        console.error(err);
        res.status(500).json({ error: err.message });
    }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`Server listening on http://localhost:${PORT}`));
