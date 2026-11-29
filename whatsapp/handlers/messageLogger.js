const { BufferJSON } = require('@whiskeysockets/baileys');
const logger = require('../../utils/logger');
const socket = require('../../config/socket');
const Message = require('../../models/Message');

const REAL_MEDIA_TYPES = new Set(['image', 'video', 'audio', 'document', 'sticker']);

// Keep only what's needed to re-download media (mediaKey, directPath, url, hashes).
// Drops the inline thumbnail, which can be several KB per message.
function serializeRaw(flattened, type) {
  if (!REAL_MEDIA_TYPES.has(type)) return null;
  try {
    const content = { ...flattened.message };
    for (const k of Object.keys(content)) {
      if (content[k] && typeof content[k] === 'object') {
        const { jpegThumbnail, ...rest } = content[k];
        content[k] = rest;
      }
    }
    return JSON.stringify(content, BufferJSON.replacer);
  } catch {
    return null;
  }
}

async function log(sessionId, flattened, classification, extras) {
  const { type } = classification;
  const rawKey = {
    remoteJid: flattened.key.remoteJid,
    fromMe: !!flattened.key.fromMe,
    id: flattened.key.id,
    participant: flattened.key.participant || null
  };

  const media = REAL_MEDIA_TYPES.has(type)
    ? {
        cloudinaryUrl: null,
        cloudinaryPublicId: null,
        cloudinaryResourceType: null,
        mimetype: extras.mimetype || null,
        fileName: extras.fileName || null,
        sizeBytes: extras.sizeBytes || null
      }
    : undefined;

  const doc = {
    sessionId,
    msgId: flattened.key.id,
    chatJid: flattened.key.remoteJid,
    senderJid: extras.senderJid,
    fromMe: !!flattened.key.fromMe,
    timestamp: extras.timestamp || new Date(),
    type,
    text: extras.text || null,
    media,
    wrappers: extras.wrappers || [],
    rawKey,
    rawMessage: serializeRaw(flattened, type),
    pushName: flattened.pushName || null
  };

  try {
    const created = await Message.create(doc);

    socket.emitNewMessage({
      sessionId,
      msgId: doc.msgId,
      chatJid: doc.chatJid,
      senderJid: doc.senderJid,
      type: doc.type,
      text: doc.text,
      timestamp: doc.timestamp
    });

    return { doc: created, deduped: false };
  } catch (err) {
    if (err.code === 11000) {
      return { doc: null, deduped: true };
    }
    logger.error({ err, sessionId, msgId: doc.msgId }, 'messageLogger.log failed');
    return { doc: null, deduped: false, error: err };
  }
}

async function updateMedia(sessionId, msgId, media) {
  try {
    await Message.updateOne(
      { sessionId, msgId },
      {
        $set: {
          'media.cloudinaryUrl': media.url || null,
          'media.cloudinaryPublicId': media.publicId || null,
          'media.cloudinaryResourceType': media.resourceType || null
        }
      }
    );
  } catch (err) {
    logger.warn({ err, sessionId, msgId }, 'messageLogger.updateMedia failed');
  }
}

module.exports = { log, updateMedia };
