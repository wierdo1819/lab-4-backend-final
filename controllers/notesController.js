const { Note } = require('../models/Note');
const { appEmitter } = require('../events/appEmitter');

function sanitizeTags(rawTags) {
  if (!Array.isArray(rawTags)) return [];
  return rawTags
    .map((t) => String(t).trim().toLowerCase())
    .filter(Boolean)
    .slice(0, 8);
}

function canAccessNote(note, user) {
  return String(note.owner) === String(user.id) || user.role === 'admin';
}

async function createNote(req, res, next) {
  try {
    const title = (req.body.title || '').trim();
    const content = (req.body.content || '').trim();

    if (!title || !content) {
      return res.status(400).json({ message: 'Title and content are required' });
    }

    const note = await Note.create({
      title,
      content,
      owner: req.user.id,
      ownerUsername: req.user.username,
      tags: sanitizeTags(req.body.tags),
      pinned: Boolean(req.body.pinned),
      color: (req.body.color || 'indigo').trim(),
    });

    appEmitter.emitDomainEvent('note:created', {
      actorId: req.user.id,
      actorUsername: req.user.username,
      actorRole: req.user.role,
      summary: `${req.user.username} created note "${note.title}"`,
      metadata: { noteId: note._id },
    });

    return res.status(201).json(note);
  } catch (err) {
    return next(err);
  }
}

async function getNotes(req, res, next) {
  try {
    const notes = await Note.find(
      { owner: req.user.id },
      { sort: { createdAt: -1 } }
    );

    const search = (req.query.q || '').trim().toLowerCase();
    const filtered = search
      ? notes.filter(
          (n) =>
            n.title.toLowerCase().includes(search) ||
            n.content.toLowerCase().includes(search) ||
            (Array.isArray(n.tags) && n.tags.some((t) => t.includes(search)))
        )
      : notes;

    filtered.sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)));
    return res.status(200).json(filtered);
  } catch (err) {
    return next(err);
  }
}

async function getNoteById(req, res, next) {
  try {
    const note = await Note.findById(req.params.id);
    if (!note) {
      return res.status(404).json({ message: 'Note not found' });
    }
    if (!canAccessNote(note, req.user)) {
      return res.status(403).json({ message: 'Forbidden: you do not own this note' });
    }
    return res.status(200).json(note);
  } catch (err) {
    return next(err);
  }
}

async function updateNote(req, res, next) {
  try {
    const existing = await Note.findById(req.params.id);
    if (!existing) {
      return res.status(404).json({ message: 'Note not found' });
    }
    if (!canAccessNote(existing, req.user)) {
      return res.status(403).json({ message: 'Forbidden: you do not own this note' });
    }

    const updates = {};
    if (req.body.title !== undefined) {
      const title = String(req.body.title).trim();
      if (!title) return res.status(400).json({ message: 'Title cannot be empty' });
      updates.title = title;
    }
    if (req.body.content !== undefined) {
      const content = String(req.body.content).trim();
      if (!content) return res.status(400).json({ message: 'Content cannot be empty' });
      updates.content = content;
    }
    if (req.body.tags !== undefined) {
      updates.tags = sanitizeTags(req.body.tags);
    }
    if (req.body.pinned !== undefined) {
      updates.pinned = Boolean(req.body.pinned);
    }
    if (req.body.color !== undefined) {
      updates.color = String(req.body.color).trim() || 'indigo';
    }

    const updated = await Note.updateById(req.params.id, updates);

    appEmitter.emitDomainEvent('note:updated', {
      actorId: req.user.id,
      actorUsername: req.user.username,
      actorRole: req.user.role,
      summary: `${req.user.username} updated note "${updated.title}"`,
      metadata: { noteId: updated._id },
    });

    return res.status(200).json(updated);
  } catch (err) {
    return next(err);
  }
}

async function deleteNote(req, res, next) {
  try {
    const existing = await Note.findById(req.params.id);
    if (!existing) {
      return res.status(404).json({ message: 'Note not found' });
    }
    if (!canAccessNote(existing, req.user)) {
      return res.status(403).json({ message: 'Forbidden: you do not own this note' });
    }

    await Note.deleteById(req.params.id);

    appEmitter.emitDomainEvent('note:deleted', {
      actorId: req.user.id,
      actorUsername: req.user.username,
      actorRole: req.user.role,
      summary: `${req.user.username} deleted note "${existing.title}"`,
      metadata: { noteId: existing._id },
    });

    return res.status(200).json({ message: 'Note deleted', id: String(existing._id) });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  createNote,
  getNotes,
  getNoteById,
  updateNote,
  deleteNote,
};
