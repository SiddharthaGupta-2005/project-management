import mongoose from "mongoose";
import { Notification } from "../models/notification.models.js";
import { User } from "../models/user.models.js";
import { EMAIL_JOB_TYPES, enqueueEmailJob } from "../queues/email.queue.js";

/**
 * Non-blocking notification dispatcher.
 * Deduplicates recipients, skips the actor, and swallows any errors so core API actions never fail.
 */
export async function dispatchNotifications({
  recipients = [],
  actorId,
  projectId,
  taskId = null,
  issueKey = "",
  type,
  title,
  body = "",
  link = "",
  sendEmailAlert = false,
}) {
  try {
    if (!actorId || !projectId || !type || !title) return [];

    const actorStr = actorId.toString();
    const uniqueRecipientIds = Array.from(
      new Set(
        recipients
          .filter(Boolean)
          .map((id) => id.toString())
          .filter(
            (id) => id !== actorStr && mongoose.Types.ObjectId.isValid(id)
          )
      )
    );

    if (uniqueRecipientIds.length === 0) return [];

    const docs = uniqueRecipientIds.map((rid) => ({
      recipient: new mongoose.Types.ObjectId(rid),
      actor: new mongoose.Types.ObjectId(actorStr),
      project: new mongoose.Types.ObjectId(projectId.toString()),
      task: taskId ? new mongoose.Types.ObjectId(taskId.toString()) : null,
      issueKey: issueKey || "",
      type,
      title: String(title).slice(0, 200),
      body: String(body || "").slice(0, 500),
      link: String(link || "").slice(0, 300),
      isRead: false,
    }));

    const created = await Notification.insertMany(docs);

    if (
      sendEmailAlert &&
      (process.env.SMTP_HOST || process.env.MAILTRAP_SMTP_HOST || process.env.REDIS_URL)
    ) {
      User.find({ _id: { $in: uniqueRecipientIds } })
        .select("email fullName username")
        .lean()
        .then((users) => {
          for (const u of users) {
            if (!u.email) continue;
            enqueueEmailJob({
              type: EMAIL_JOB_TYPES.NOTIFICATION_ALERT,
              email: u.email,
              subject: title,
              name: u.fullName || u.username || "Team member",
              intro: body || title,
            }).catch(() => {});
          }
        })
        .catch(() => {});
    }

    return created;
  } catch {
    return [];
  }
}
