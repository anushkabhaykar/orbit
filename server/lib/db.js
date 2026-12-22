import { MongoClient } from 'mongodb';

let cachedClient = null;
let cachedDb = null;
let connectionAttempted = false;

// Graceful in-memory fallback store when MONGODB_URI is not configured
const memoryStore = new Map();

export function isMongoConfigured() {
    return Boolean(process.env.MONGODB_URI && process.env.MONGODB_URI.trim().length > 0);
}

async function getCollection() {
    if (!isMongoConfigured()) return null;

    if (cachedDb) {
        return cachedDb.collection('briefs');
    }

    if (connectionAttempted && !cachedClient) {
        return null;
    }

    try {
        connectionAttempted = true;
        const uri = process.env.MONGODB_URI.trim();
        const dbName = process.env.MONGODB_DB_NAME?.trim() || 'orbit';
        const client = new MongoClient(uri, {
            serverSelectionTimeoutMS: 4000,
        });
        await client.connect();
        cachedClient = client;
        cachedDb = client.db(dbName);
        return cachedDb.collection('briefs');
    } catch (err) {
        console.warn('[ORBIT DB] MongoDB unavailable, falling back to memory store:', err.message);
        cachedClient = null;
        cachedDb = null;
        return null;
    }
}

export async function getStorageMode() {
    const col = await getCollection();
    return col ? 'mongodb' : 'memory';
}

export async function saveBrief(brief) {
    const col = await getCollection();
    if (col) {
        await col.updateOne(
            { id: brief.id },
            { $set: brief },
            { upsert: true }
        );
        return { record: brief, storage: 'mongodb' };
    }

    memoryStore.set(brief.id, brief);
    // Keep in-memory store bounded to avoid unbounded growth
    if (memoryStore.size > 100) {
        const oldestKey = memoryStore.keys().next().value;
        memoryStore.delete(oldestKey);
    }
    return { record: brief, storage: 'memory' };
}

export async function listBriefs(limit = 30) {
    const col = await getCollection();
    if (col) {
        const items = await col
            .find({}, { projection: { _id: 0 } })
            .sort({ updatedAt: -1 })
            .limit(limit)
            .toArray();
        return { items, storage: 'mongodb' };
    }

    const items = Array.from(memoryStore.values())
        .sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt))
        .slice(0, limit);
    return { items, storage: 'memory' };
}

export async function getBriefById(id) {
    const col = await getCollection();
    if (col) {
        const item = await col.findOne({ id }, { projection: { _id: 0 } });
        return { item, storage: 'mongodb' };
    }
    return { item: memoryStore.get(id) || null, storage: 'memory' };
}

export async function updateBrief(id, patch) {
    const updatedAt = new Date().toISOString();
    const col = await getCollection();

    if (col) {
        const res = await col.findOneAndUpdate(
            { id },
            { $set: { ...patch, updatedAt } },
            { returnDocument: 'after', projection: { _id: 0 } }
        );
        return { item: res || null, storage: 'mongodb' };
    }

    const existing = memoryStore.get(id);
    if (!existing) return { item: null, storage: 'memory' };
    const merged = { ...existing, ...patch, updatedAt };
    memoryStore.set(id, merged);
    return { item: merged, storage: 'memory' };
}

export async function deleteBrief(id) {
    const col = await getCollection();
    if (col) {
        const res = await col.deleteOne({ id });
        return { deleted: res.deletedCount > 0, storage: 'mongodb' };
    }
    return { deleted: memoryStore.delete(id), storage: 'memory' };
}