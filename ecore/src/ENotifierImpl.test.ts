// *****************************************************************************
// Copyright(c) 2021 MASA Group
//
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// *****************************************************************************

import { instance, mock, verify } from "ts-mockito"
import { describe, expect, test } from "vitest"
import {
    AbstractEAdapter,
    AbstractNotification,
    EAdapter,
    ENotification,
    ENotifierImpl,
    EStructuralFeature,
    EventType,
    ImmutableEList
} from "./internal.js"

describe("ENotifierImpl", () => {
    test("constructor", () => {
        const n = new ENotifierImpl()
        expect(n.eDeliver()).toBeTruthy()
        expect(n.eAdapters().isEmpty()).toBeTruthy()
    })
    test("eDeliver", () => {
        const n = new ENotifierImpl()
        expect(n.eDeliver()).toBeTruthy()
        n.eSetDeliver(false)
        expect(n.eDeliver()).toBeFalsy()
    })
    test("eAdapters", () => {
        const n = new ENotifierImpl()
        expect(n.eBasicAdapters()).toBeNull()
        expect(n.eAdapters()).not.toBeNull()
        expect(n.eBasicAdapters()).not.toBeNull()
    })
    test("eNotify", () => {
        // mocks
        const mockAdapter = mock<EAdapter>()
        const mockNotification = mock<ENotification>()
        const adapter = instance(mockAdapter)
        const notification = instance(mockNotification)

        // call
        const n = new ENotifierImpl()
        n.eAdapters().add(adapter)
        n.eNotify(notification)

        // checks
        verify(mockAdapter.notifyChanged(notification)).called()
    })
})

class TestNotification extends AbstractNotification {
    constructor(private _notifier: ENotifierImpl) {
        super(EventType.SET, null, null, -1)
    }
    getFeature(): EStructuralFeature | null {
        return null
    }
    getFeatureID(): number {
        return -1
    }
    getNotifier(): ENotifierImpl {
        return this._notifier
    }
}

// an adapter recording the notifications it received, and running action on each one but the
// REMOVING_ADAPTER ones
class ActionAdapter extends AbstractEAdapter {
    received: ENotification[] = []
    constructor(
        private _name: string,
        private _log: string[],
        private _action: (n: ENotification) => void = () => {}
    ) {
        super()
    }
    notifyChanged(notification: ENotification): void {
        if (notification.getEventType() == EventType.REMOVING_ADAPTER) return
        this.received.push(notification)
        this._log.push(this._name)
        this._action(notification)
    }
}

// the adapters list is copied on write, as EMF BasicNotifierImpl.EAdapterList: a notification is
// sent to the adapters of the notifier when it is sent, whatever they do to the list meanwhile
describe("ENotifierImpl adapters changed during a notification", () => {
    test("adapters removing and adding adapters", () => {
        const n = new ENotifierImpl()
        const log: string[] = []
        const added = new ActionAdapter("added", log)
        const c = new ActionAdapter("c", log)
        const a = new ActionAdapter("a", log, () => {
            // removes itself, removes a later adapter, adds a new one
            n.eAdapters().remove(a)
            n.eAdapters().remove(c)
            n.eAdapters().add(added)
        })
        const b = new ActionAdapter("b", log, () => n.eAdapters().moveTo(0, 1))
        n.eAdapters().addAll(new ImmutableEList<EAdapter>([a, b, c]))

        n.eNotify(new TestNotification(n))
        expect(log).toEqual(["a", "b", "c"])
        expect(n.eAdapters().toArray()).toEqual([added, b])

        // the next notification is sent to the adapters of the list
        log.length = 0
        n.eNotify(new TestNotification(n))
        expect(log).toEqual(["added", "b"])
        expect(n.eAdapters().toArray()).toEqual([b, added])
    })

    test("adapters cleared and a nested notification", () => {
        const n = new ENotifierImpl()
        const log: string[] = []
        const other = new ActionAdapter("other", log)
        let nested = false
        const a = new ActionAdapter("a", log, () => {
            if (!nested) {
                nested = true
                // a nested notification is sent to the adapters of the list at that time
                n.eAdapters().add(other)
                n.eNotify(new TestNotification(n))
                n.eAdapters().clear()
            }
        })
        const b = new ActionAdapter("b", log)
        n.eAdapters().add(a)
        n.eAdapters().add(b)

        n.eNotify(new TestNotification(n))
        expect(log).toEqual(["a", "a", "b", "other", "b"])
        expect(n.eAdapters().isEmpty()).toBeTruthy()

        n.eAdapters().add(b)
        log.length = 0
        n.eNotify(new TestNotification(n))
        expect(log).toEqual(["b"])
    })
})
