// *****************************************************************************
// Copyright(c) 2021 MASA Group
//
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// *****************************************************************************

import { AbstractNotification, ENotification, ENotificationChain, ENotifier } from "./internal.js"

// the number of notifications past which a chain indexes them by notifier and feature ID
const INDEX_SIZE = 16

// isIndexable tells whether n merges as AbstractNotification, which merges only a notification of the
// same notifier and feature ID
function isIndexable(n: ENotification): boolean {
    return n instanceof AbstractNotification && n.merge === AbstractNotification.prototype.merge
}

export class NotificationChain implements ENotificationChain {
    private _notifications: ENotification[]
    // past INDEX_SIZE notifications, while they all merge as AbstractNotification: the positions of
    // the notifications of each notifier and feature ID, in chain order; null before
    private _index: Map<ENotifier, Map<number, number[]>> | null = null
    // a notification of another kind is in the chain: the index is no longer used
    private _others = false

    constructor() {
        this._notifications = []
    }

    // add adds a notification to the chain: the first notification of the chain that merges it, if
    // any, does, else it is appended. A chain of n notifications would call n merge, n^2/2 to build
    // it: past INDEX_SIZE notifications, while they all merge as AbstractNotification, it calls merge
    // on the notifications of the same notifier and feature ID only, in order, the only ones whose
    // merge can return true.
    add(notification: ENotification): boolean {
        if (!notification) return false

        if (!this._index && !this._others && this._notifications.length >= INDEX_SIZE) {
            this.buildIndex()
        }
        if (this._index) {
            if (isIndexable(notification)) {
                const positions = this.positionsOf(this._index, notification)
                for (const i of positions) {
                    if (this._notifications[i].merge(notification)) return false
                }
                positions.push(this._notifications.length)
                this._notifications.push(notification)
                return true
            }
            // another notification: merge is called on each notification from now
            this._index = null
            this._others = true
        }

        for (const n of this._notifications) {
            if (n.merge(notification)) return false
        }

        this._notifications.push(notification)
        return true
    }

    // positionsOf returns the positions of the notifications of the notifier and the feature ID of n
    private positionsOf(index: Map<ENotifier, Map<number, number[]>>, n: ENotification): number[] {
        const notifier = n.getNotifier()
        let features = index.get(notifier)
        if (!features) {
            features = new Map<number, number[]>()
            index.set(notifier, features)
        }
        const featureID = n.getFeatureID()
        let positions = features.get(featureID)
        if (!positions) {
            positions = []
            features.set(featureID, positions)
        }
        return positions
    }

    // buildIndex indexes the notifications of the chain, or marks it as holding a notification of
    // another kind
    private buildIndex(): void {
        const index = new Map<ENotifier, Map<number, number[]>>()
        for (const [i, n] of this._notifications.entries()) {
            if (!isIndexable(n)) {
                this._others = true
                return
            }
            this.positionsOf(index, n).push(i)
        }
        this._index = index
    }

    dispatch(): void {
        for (const notification of this._notifications) {
            if (notification.getNotifier()) notification.getNotifier().eNotify(notification)
        }
    }
}
