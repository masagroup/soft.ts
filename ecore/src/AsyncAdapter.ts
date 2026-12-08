// *****************************************************************************
// Copyright(c) 2021 MASA Group
//
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// *****************************************************************************

import { AbstractEAdapter, ENotification } from "./internal.js"

// AsyncAdapter is an adapter whose notifications are handled asynchronously, one after the other.
// A notifier sends its notifications synchronously: notifyChanged queues the notification and
// returns, and notifyChangedAsync handles it once the notifications queued before it are handled.
// The notifications are handled in the order they were sent, never two at a time, and an error
// of one does not stop the next ones: it is given to handleError.
//
// The handling runs after the change that sent the notification: the notification gives the old
// and new values of the change, but the model may have changed again since. An AsyncAdapter may be
// added to a notifier beside synchronous adapters.
export abstract class AsyncAdapter extends AbstractEAdapter {
    // the end of the queue: resolved when the notifications queued so far are handled. It never
    // rejects, so that a failed notification does not stop the next ones
    private _tail: Promise<void> = Promise.resolve()
    private _pending = 0

    notifyChanged(notification: ENotification): void {
        this._pending++
        this._tail = this._tail.then(async () => {
            try {
                await this.notifyChangedAsync(notification)
            } catch (error) {
                this.reportError(error, notification)
            } finally {
                this._pending--
            }
        })
    }

    // notifyChangedAsync handles a notification, after the notifications sent before it
    abstract notifyChangedAsync(notification: ENotification): Promise<void> | void

    // handleError is given the error of notifyChangedAsync for a notification. By default it
    // rethrows it as an unhandled promise rejection, as an error of a synchronous adapter reaches
    // the code that made the change.
    protected handleError(error: unknown, _notification: ENotification): void {
        void Promise.reject(error)
    }

    // flush returns a promise resolved when the notifications queued so far are handled
    flush(): Promise<void> {
        return this._tail
    }

    // pending returns the number of notifications queued and not yet handled
    pending(): number {
        return this._pending
    }

    private reportError(error: unknown, notification: ENotification): void {
        try {
            this.handleError(error, notification)
        } catch (e) {
            // an error of handleError does not stop the queue either
            void Promise.reject(e)
        }
    }
}
