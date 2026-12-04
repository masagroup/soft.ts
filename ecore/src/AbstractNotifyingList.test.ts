// *****************************************************************************
// Copyright(c) 2021 MASA Group
//
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// *****************************************************************************

import { anything, capture, instance, mock, resetCalls, verify, when } from "ts-mockito"
import { describe, expect, test } from "vitest"
import {
    AbstractNotifyingList,
    EAdapter,
    ENotificationChain,
    ENotifier,
    EStructuralFeature,
    EList,
    EventType,
    ImmutableEList
} from "./internal.js"
import { newMetaModel, record } from "./testing/NotifyingLists.js"

class NotifyingListTest<E> extends AbstractNotifyingList<E> {
    private _mockNotifier: ENotifier
    private _mockFeature: EStructuralFeature
    private _mockAdapter: EAdapter
    private _mockChain: ENotificationChain
    private _notifier: ENotifier
    private _feature: EStructuralFeature
    private _adapter: EAdapter
    private _chain: ENotificationChain

    constructor(v: E[] = []) {
        super(v)
        this._mockNotifier = mock<ENotifier>()
        this._mockFeature = mock<EStructuralFeature>()
        this._mockAdapter = mock<EAdapter>()
        this._mockChain = mock<ENotificationChain>()

        this._notifier = instance(this._mockNotifier)
        this._feature = instance(this._mockFeature)
        this._adapter = instance(this._mockAdapter)
        this._chain = instance(this._mockChain)

        when(this._mockNotifier.eDeliver()).thenReturn(true)
        when(this._mockNotifier.eAdapters()).thenReturn(new ImmutableEList([this._adapter]))
        when(this._mockFeature.getFeatureID()).thenReturn(0)
    }

    getMockNotifier(): ENotifier {
        return this._mockNotifier
    }

    getMockChain(): ENotificationChain {
        return this._mockChain
    }

    getNotifier(): ENotifier {
        return this._notifier
    }

    getMockFeature(): EStructuralFeature {
        return this._mockFeature
    }

    getFeature(): EStructuralFeature {
        return this._feature
    }

    getFeatureID(): number {
        return this._feature.getFeatureID()
    }

    getChain(): ENotificationChain {
        return this._chain
    }
}

class NonUniqueNotifyingListTest<E> extends NotifyingListTest<E> {
    constructor(v: E[] = []) {
        super(v)
        this._isUnique = false
    }
}

describe("AbstractNotifyingList", () => {
    test("add", () => {
        // add
        const l = new NotifyingListTest<number>()
        l.add(3)
        // check notification
        verify(l.getMockNotifier().eNotify(anything())).once()
        let n = capture(l.getMockNotifier().eNotify).last()[0]
        expect(n).not.toBeNull()
        expect(n.getEventType()).toBe(EventType.ADD)
        expect(n.getNotifier()).toBe(l.getNotifier())
        expect(n.getFeature()).toBe(l.getFeature())
        expect(n.getFeatureID()).toBe(l.getFeatureID())
        expect(n.getOldValue()).toBeNull()
        expect(n.getNewValue()).toBe(3)
        expect(n.getPosition()).toBe(0)
        expect(l.toArray()).toEqual([3])

        resetCalls(l.getMockNotifier())

        // add
        l.add(4)
        verify(l.getMockNotifier().eNotify(anything())).once()
        n = capture(l.getMockNotifier().eNotify).last()[0]
        expect(n).not.toBeNull()
        expect(n.getEventType()).toBe(EventType.ADD)
        expect(n.getNotifier()).toBe(l.getNotifier())
        expect(n.getFeature()).toBe(l.getFeature())
        expect(n.getFeatureID()).toBe(l.getFeatureID())
        expect(n.getOldValue()).toBeNull()
        expect(n.getNewValue()).toBe(4)
        expect(n.getPosition()).toBe(1)
        expect(l.toArray()).toEqual([3, 4])
    })

    test("addAll", () => {
        // add many
        const l = new NotifyingListTest<number>()
        l.addAll(new ImmutableEList<number>([2, 3]))
        // check notification
        verify(l.getMockNotifier().eNotify(anything())).once()
        let n = capture(l.getMockNotifier().eNotify).last()[0]
        expect(n).not.toBeNull()
        expect(n.getEventType()).toBe(EventType.ADD_MANY)
        expect(n.getNotifier()).toBe(l.getNotifier())
        expect(n.getFeature()).toBe(l.getFeature())
        expect(n.getFeatureID()).toBe(l.getFeatureID())
        expect(n.getOldValue()).toBeNull()
        expect(n.getNewValue()).toEqual([2, 3])
        expect(n.getPosition()).toBe(0)
        expect(l.toArray()).toEqual([2, 3])

        resetCalls(l.getMockNotifier())

        // add
        l.addAll(new ImmutableEList<number>([4]))
        verify(l.getMockNotifier().eNotify(anything())).once()
        n = capture(l.getMockNotifier().eNotify).last()[0]
        expect(n).not.toBeNull()
        expect(n.getEventType()).toBe(EventType.ADD)
        expect(n.getNotifier()).toBe(l.getNotifier())
        expect(n.getFeature()).toBe(l.getFeature())
        expect(n.getFeatureID()).toBe(l.getFeatureID())
        expect(n.getOldValue()).toBeNull()
        expect(n.getNewValue()).toBe(4)
        expect(n.getPosition()).toBe(2)
        expect(l.toArray()).toEqual([2, 3, 4])
    })

    test("insert", () => {
        const l = new NotifyingListTest<number>()
        l.insert(0, 1)
        // check notification
        verify(l.getMockNotifier().eNotify(anything())).once()
        let n = capture(l.getMockNotifier().eNotify).last()[0]
        expect(n).not.toBeNull()
        expect(n.getEventType()).toBe(EventType.ADD)
        expect(n.getNotifier()).toBe(l.getNotifier())
        expect(n.getFeature()).toBe(l.getFeature())
        expect(n.getFeatureID()).toBe(l.getFeatureID())
        expect(n.getOldValue()).toBeNull()
        expect(n.getNewValue()).toBe(1)
        expect(n.getPosition()).toBe(0)
        expect(l.toArray()).toEqual([1])

        resetCalls(l.getMockNotifier())

        l.insert(0, 2)
        verify(l.getMockNotifier().eNotify(anything())).once()
        n = capture(l.getMockNotifier().eNotify).last()[0]
        expect(n).not.toBeNull()
        expect(n.getEventType()).toBe(EventType.ADD)
        expect(n.getNotifier()).toBe(l.getNotifier())
        expect(n.getFeature()).toBe(l.getFeature())
        expect(n.getFeatureID()).toBe(l.getFeatureID())
        expect(n.getOldValue()).toBeNull()
        expect(n.getNewValue()).toBe(2)
        expect(n.getPosition()).toBe(0)
        expect(l.toArray()).toEqual([2, 1])

        resetCalls(l.getMockNotifier())

        l.insert(1, 3)
        verify(l.getMockNotifier().eNotify(anything())).once()
        n = capture(l.getMockNotifier().eNotify).last()[0]
        expect(n).not.toBeNull()
        expect(n.getEventType()).toBe(EventType.ADD)
        expect(n.getNotifier()).toBe(l.getNotifier())
        expect(n.getFeature()).toBe(l.getFeature())
        expect(n.getFeatureID()).toBe(l.getFeatureID())
        expect(n.getOldValue()).toBeNull()
        expect(n.getNewValue()).toBe(3)
        expect(n.getPosition()).toBe(1)
        expect(l.toArray()).toEqual([2, 3, 1])
    })

    test("insertAll", () => {
        const l = new NotifyingListTest<number>()
        expect(l.insertAll(0, new ImmutableEList([1, 2, 3]))).toBeTruthy()
        verify(l.getMockNotifier().eNotify(anything())).once()
        let n = capture(l.getMockNotifier().eNotify).last()[0]
        expect(n).not.toBeNull()
        expect(n.getEventType()).toBe(EventType.ADD_MANY)
        expect(n.getNotifier()).toBe(l.getNotifier())
        expect(n.getFeature()).toBe(l.getFeature())
        expect(n.getFeatureID()).toBe(l.getFeatureID())
        expect(n.getOldValue()).toBeNull()
        expect(n.getNewValue()).toEqual([1, 2, 3])
        expect(n.getPosition()).toBe(0)
        expect(l.toArray()).toEqual([1, 2, 3])
        expect(l.toArray()).toEqual([1, 2, 3])

        resetCalls(l.getMockNotifier())

        l.insertAll(1, new ImmutableEList([4, 5]))
        verify(l.getMockNotifier().eNotify(anything())).once()
        n = capture(l.getMockNotifier().eNotify).last()[0]
        expect(n).not.toBeNull()
        expect(n.getEventType()).toBe(EventType.ADD_MANY)
        expect(n.getNotifier()).toBe(l.getNotifier())
        expect(n.getFeature()).toBe(l.getFeature())
        expect(n.getFeatureID()).toBe(l.getFeatureID())
        expect(n.getOldValue()).toBeNull()
        expect(n.getNewValue()).toEqual([4, 5])
        expect(n.getPosition()).toBe(1)
        expect(l.toArray()).toEqual([1, 4, 5, 2, 3])

        expect(l.insertAll(0, new ImmutableEList())).toBeFalsy()
    })

    test("addAll of a non-unique list to itself notifies the added elements", () => {
        const l = new NonUniqueNotifyingListTest<number>([1, 2])
        expect(l.addAll(l)).toBeTruthy()
        verify(l.getMockNotifier().eNotify(anything())).once()
        let n = capture(l.getMockNotifier().eNotify).last()[0]
        expect(n.getEventType()).toBe(EventType.ADD_MANY)
        expect(n.getNewValue()).toEqual([1, 2])
        expect(n.getPosition()).toBe(2)
        expect(l.toArray()).toEqual([1, 2, 1, 2])

        const one = new NonUniqueNotifyingListTest<number>([1])
        expect(one.insertAll(0, one)).toBeTruthy()
        verify(one.getMockNotifier().eNotify(anything())).once()
        n = capture(one.getMockNotifier().eNotify).last()[0]
        expect(n.getEventType()).toBe(EventType.ADD)
        expect(n.getNewValue()).toBe(1)
        expect(n.getPosition()).toBe(0)
        expect(one.toArray()).toEqual([1, 1])
    })

    test("set", () => {
        const l = new NotifyingListTest<number>([1, 2])
        l.set(1, 3)
        verify(l.getMockNotifier().eNotify(anything())).once()
        const n = capture(l.getMockNotifier().eNotify).last()[0]
        expect(n).not.toBeNull()
        expect(n.getEventType()).toBe(EventType.SET)
        expect(n.getNotifier()).toBe(l.getNotifier())
        expect(n.getFeature()).toBe(l.getFeature())
        expect(n.getFeatureID()).toBe(l.getFeatureID())
        expect(n.getOldValue()).toBe(2)
        expect(n.getNewValue()).toBe(3)
        expect(n.getPosition()).toBe(1)
        expect(l.toArray()).toEqual([1, 3])
    })

    test("removeAt", () => {
        const l = new NotifyingListTest<number>([1, 2])
        l.removeAt(1)
        verify(l.getMockNotifier().eNotify(anything())).once()
        const n = capture(l.getMockNotifier().eNotify).last()[0]
        expect(n).not.toBeNull()
        expect(n.getEventType()).toBe(EventType.REMOVE)
        expect(n.getNotifier()).toBe(l.getNotifier())
        expect(n.getFeature()).toBe(l.getFeature())
        expect(n.getFeatureID()).toBe(l.getFeatureID())
        expect(n.getOldValue()).toBe(2)
        expect(n.getNewValue()).toBeNull()
        expect(n.getPosition()).toBe(1)
        expect(l.toArray()).toEqual([1])
    })

    test("addWithNotification", () => {
        const l = new NotifyingListTest<number>()
        l.addWithNotification(1, l.getChain())
        verify(l.getMockChain().add(anything())).once()
        const n = capture(l.getMockChain().add).last()[0]
        expect(n).not.toBeNull()
        expect(n.getEventType()).toBe(EventType.ADD)
        expect(n.getNotifier()).toBe(l.getNotifier())
        expect(n.getFeature()).toBe(l.getFeature())
        expect(n.getFeatureID()).toBe(l.getFeatureID())
        expect(n.getOldValue()).toBeNull()
        expect(n.getNewValue()).toBe(1)
        expect(n.getPosition()).toBe(0)
        expect(l.toArray()).toEqual([1])
    })

    test("removeWithNotification", () => {
        const l = new NotifyingListTest<number>([1])
        l.removeWithNotification(1, l.getChain())
        verify(l.getMockChain().add(anything())).once()
        const n = capture(l.getMockChain().add).last()[0]
        expect(n).not.toBeNull()
        expect(n.getEventType()).toBe(EventType.REMOVE)
        expect(n.getNotifier()).toBe(l.getNotifier())
        expect(n.getFeature()).toBe(l.getFeature())
        expect(n.getFeatureID()).toBe(l.getFeatureID())
        expect(n.getOldValue()).toBe(1)
        expect(n.getNewValue()).toBeNull()
        expect(n.getPosition()).toBe(0)
        expect(l.toArray()).toEqual([])

        l.removeWithNotification(2, l.getChain())
    })

    test("setWithNotification", () => {
        const l = new NotifyingListTest<number>([1])
        l.setWithNotification(0, 2, l.getChain())
        verify(l.getMockChain().add(anything())).once()
        const n = capture(l.getMockChain().add).last()[0]
        expect(n).not.toBeNull()
        expect(n.getEventType()).toBe(EventType.SET)
        expect(n.getNotifier()).toBe(l.getNotifier())
        expect(n.getFeature()).toBe(l.getFeature())
        expect(n.getFeatureID()).toBe(l.getFeatureID())
        expect(n.getOldValue()).toBe(1)
        expect(n.getNewValue()).toBe(2)
        expect(n.getPosition()).toBe(0)
        expect(l.toArray()).toEqual([2])
    })
})

describe("AbstractNotifyingList unset", () => {
    // the UNSET of a list never set notified the old value true: the old state was read after the
    // clear, which sets it (soft.ts audit A09)
    test("UNSET of an unsettable list never set", () => {
        const m = newMetaModel()
        m.Achildren.setUnsettable(true)
        const a = m.newA()
        const r = record(a)
        a.eUnset(m.Achildren)
        const unset = r.events.find((n) => n.getEventType() == EventType.UNSET)!
        expect(unset.getOldValue()).toBe(false)
        expect(unset.getNewValue()).toBe(false)
    })

    test("UNSET of an unsettable list set", () => {
        const m = newMetaModel()
        m.Achildren.setUnsettable(true)
        const a = m.newA()
        ;(a.eGet(m.Achildren) as EList<any>).add(m.newB())
        const r = record(a)
        a.eUnset(m.Achildren)
        const unset = r.events.find((n) => n.getEventType() == EventType.UNSET)!
        expect(unset.getOldValue()).toBe(true)
        expect(unset.getNewValue()).toBe(false)
    })
})
