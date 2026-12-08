// *****************************************************************************
// Copyright(c) 2021 MASA Group
//
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// *****************************************************************************

import { describe, expect, test } from "vitest"
import { AbstractEAdapter, AsyncAdapter, ENotification, ENotifierImpl } from "./internal.js"

let lastID = 0

// newNotification returns a distinct notification: the adapters only pass it along
function newNotification(): ENotification {
    return { id: ++lastID } as unknown as ENotification
}

function delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms))
}

class SyncAdapterTest extends AbstractEAdapter {
    received: ENotification[] = []

    notifyChanged(notification: ENotification): void {
        this.received.push(notification)
    }
}

class AsyncAdapterTest extends AsyncAdapter {
    events: string[] = []
    received: ENotification[] = []
    errors: [unknown, ENotification][] = []

    constructor(private handler?: (n: ENotification, index: number) => Promise<void> | void) {
        super()
    }

    async notifyChangedAsync(notification: ENotification): Promise<void> {
        const index = this.received.length
        this.received.push(notification)
        this.events.push(`start ${index}`)
        await this.handler?.(notification, index)
        this.events.push(`end ${index}`)
    }

    protected handleError(error: unknown, notification: ENotification): void {
        this.errors.push([error, notification])
    }
}

describe("AsyncAdapter", () => {
    test("notifyChanged queues and returns", async () => {
        const adapter = new AsyncAdapterTest()
        const notification = newNotification()
        adapter.notifyChanged(notification)
        expect(adapter.received).toEqual([])
        expect(adapter.pending()).toBe(1)
        await adapter.flush()
        expect(adapter.received).toEqual([notification])
        expect(adapter.pending()).toBe(0)
    })

    test("notifications handled in order, one at a time", async () => {
        // the first notification takes longest: it still ends first
        const adapter = new AsyncAdapterTest((_, index) => delay(30 - index * 10))
        const notifications = [newNotification(), newNotification(), newNotification()]
        for (const n of notifications) adapter.notifyChanged(n)
        expect(adapter.pending()).toBe(3)
        await adapter.flush()
        expect(adapter.received).toEqual(notifications)
        expect(adapter.events).toEqual(["start 0", "end 0", "start 1", "end 1", "start 2", "end 2"])
        expect(adapter.pending()).toBe(0)
    })

    test("synchronous handler", async () => {
        const adapter = new AsyncAdapterTest(() => {})
        adapter.notifyChanged(newNotification())
        adapter.notifyChanged(newNotification())
        await adapter.flush()
        expect(adapter.events).toEqual(["start 0", "end 0", "start 1", "end 1"])
    })

    test("an error goes to handleError and does not stop the queue", async () => {
        const error = new Error("failed")
        const adapter = new AsyncAdapterTest(async (_, index) => {
            await delay(1)
            if (index == 0) throw error
        })
        const n0 = newNotification()
        const n1 = newNotification()
        adapter.notifyChanged(n0)
        adapter.notifyChanged(n1)
        await adapter.flush()
        expect(adapter.errors).toEqual([[error, n0]])
        expect(adapter.events).toEqual(["start 0", "start 1", "end 1"])
        expect(adapter.pending()).toBe(0)
    })

    test("beside a synchronous adapter", async () => {
        const notifier = new ENotifierImpl()
        const asyncAdapter = new AsyncAdapterTest(() => delay(1))
        const syncAdapter = new SyncAdapterTest()
        notifier.eAdapters().add(asyncAdapter)
        notifier.eAdapters().add(syncAdapter)
        expect(asyncAdapter.getTarget()).toBe(notifier)

        const notification = newNotification()
        notifier.eNotify(notification)
        // the synchronous adapter has the notification when eNotify returns, the asynchronous one later
        expect(syncAdapter.received).toEqual([notification])
        expect(asyncAdapter.received).toEqual([])
        await asyncAdapter.flush()
        expect(asyncAdapter.received).toEqual([notification])
    })

    test("flush with nothing queued", async () => {
        const adapter = new AsyncAdapterTest()
        await expect(adapter.flush()).resolves.toBeUndefined()
        expect(adapter.pending()).toBe(0)
    })
})
