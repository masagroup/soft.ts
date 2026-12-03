// *****************************************************************************
// Copyright(c) 2021 MASA Group
//
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// *****************************************************************************

import { instance, mock, verify, when } from "ts-mockito"
import { describe, expect, test, vi } from "vitest"
import {
    AbstractNotification,
    ENotification,
    ENotifier,
    EObject,
    EStructuralFeature,
    EventType,
    Notification,
    NotificationChain
} from "./internal.js"

// newSetChain returns a chain of n SET notifications of the features 0 to n - 1 of notifier
function newSetChain(notifier: EObject, n: number): { chain: NotificationChain; notifications: Notification[] } {
    const chain = new NotificationChain()
    const notifications: Notification[] = []
    for (let i = 0; i < n; i++) {
        const notification = new Notification(notifier, EventType.SET, i, null, i)
        notifications.push(notification)
        expect(chain.add(notification)).toBe(true)
    }
    return { chain, notifications }
}

describe("NotificationChain", () => {
    test("constructor", () => {
        const c = new NotificationChain()
        expect(c).not.toBeNull()
    })

    test("add", () => {
        // chain
        const c = new NotificationChain()

        // mocks
        const mockNotifier = mock<ENotifier>()
        const mockNotification = mock<ENotification>()
        const notifier = instance(mockNotifier)
        const notification = instance(mockNotification)

        // when
        when(mockNotification.getEventType()).thenReturn(EventType.ADD)
        when(mockNotification.getNotifier()).thenReturn(notifier)
        when(mockNotification.merge(notification)).thenReturn(false)

        // test
        expect(c.add(notification)).toBeTruthy()
        expect(c.add(notification)).toBeTruthy()
    })

    test("dispatch", () => {
        // mocks
        const mockNotifier = mock<ENotifier>()
        const mockNotification = mock<ENotification>()
        const notifier = instance(mockNotifier)
        const notification = instance(mockNotification)

        // when
        when(mockNotification.getEventType()).thenReturn(EventType.ADD)
        when(mockNotification.getNotifier()).thenReturn(notifier)

        // test
        const c = new NotificationChain()
        expect(c.add(notification)).toBeTruthy()
        c.dispatch()

        // verifications
        verify(mockNotifier.eNotify(notification)).once()
    })
    // a long chain asks only the notifications of the notifier and the feature ID of a new
    // notification to merge it: the bulk operations of the lists build chains of one notification per
    // element, and n adds called n^2/2 merge (soft.go audit A08)
    test("addMergesSameKeyOnly", () => {
        const n = 1000
        const notifier = {} as EObject
        const { chain, notifications } = newSetChain(notifier, n)
        const merge = vi.spyOn(AbstractNotification.prototype, "merge")
        try {
            // a notification of another feature
            expect(chain.add(new Notification(notifier, EventType.SET, n, null, "other"))).toBe(true)
            // n calls before
            expect(merge.mock.calls.length).toBe(0)

            // a notification of a feature of the chain is merged into its notification
            merge.mockClear()
            expect(chain.add(new Notification(notifier, EventType.SET, 5, null, "five"))).toBe(false)
            expect(merge.mock.calls.length).toBe(1)
            expect(notifications[5].getNewValue()).toBe("five")
        } finally {
            merge.mockRestore()
        }

        // REMOVE into REMOVE_MANY
        const remove = new Notification(notifier, EventType.REMOVE, n + 1, "a", null, 0)
        expect(chain.add(remove)).toBe(true)
        expect(chain.add(new Notification(notifier, EventType.REMOVE, n + 1, "b", null, 0))).toBe(false)
        expect(remove.getEventType()).toBe(EventType.REMOVE_MANY)
        expect(remove.getOldValue()).toEqual(["a", "b"])
        // another notifier
        expect(chain.add(new Notification({} as EObject, EventType.SET, 5, null, "five"))).toBe(true)
    })

    // a chain holding a notification whose merge is not the one of AbstractNotification asks every
    // notification again
    test("addWithOtherNotifications", () => {
        const notifier = {} as EObject
        const { chain } = newSetChain(notifier, 20)
        let otherMerges = 0
        const other = new (class extends AbstractNotification {
            getNotifier(): ENotifier {
                return notifier
            }
            getFeature(): EStructuralFeature | null {
                return null
            }
            getFeatureID(): number {
                return 100
            }
            merge(): boolean {
                otherMerges++
                return false
            }
        })(EventType.SET, null, null, -1)
        expect(chain.add(other)).toBe(true)
        expect(chain.add(new Notification(notifier, EventType.SET, 50, null, "x"))).toBe(true)
        expect(otherMerges).toBe(1)
    })
})
