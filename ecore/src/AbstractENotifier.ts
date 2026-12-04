// *****************************************************************************
// Copyright(c) 2021 MASA Group
//
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// *****************************************************************************

import {
    AbstractNotification,
    BasicEList,
    Collection,
    EAdapter,
    EList,
    ENotification,
    ENotifier,
    EStructuralFeature,
    EventType,
    ImmutableEList
} from "./internal.js"

class AbstractENotifierNotification extends AbstractNotification {
    private _notifier: AbstractENotifier

    constructor(notifier: AbstractENotifier, eventType: EventType, oldValue: any, newValue: any, position: number) {
        super(eventType, oldValue, newValue, position)
        this._notifier = notifier
    }

    getFeature(): EStructuralFeature | null {
        return null
    }

    getFeatureID(): number {
        return -1
    }

    getNotifier(): ENotifier {
        return this._notifier
    }
}

// AbstractENotifierList is the adapters of a notifier, a copy on write list as EMF's
// BasicNotifierImpl.EAdapterList: data gives the array of the list, which the list copies before
// it changes it once given. The notifications are sent to it.
export class AbstractENotifierList extends BasicEList<EAdapter> {
    private _notifier: AbstractENotifier
    // true when the array was given by data: a change copies it first
    private _safe = false

    constructor(notifier: AbstractENotifier) {
        super([], true)
        this._notifier = notifier
    }

    // data returns the adapters of the list, unchanged by the changes of the list, as EMF's
    // EAdapterList.data: a change copies the array first
    data(): readonly EAdapter[] {
        this._safe = true
        return this._v
    }

    // ensureSafety copies the array given by data before it is changed. A clear replaces it.
    private ensureSafety(): void {
        if (this._safe) {
            this._v = this._v.slice()
            this._safe = false
        }
    }

    removeAt(index: number): EAdapter {
        this.ensureSafety()
        return super.removeAt(index)
    }

    protected doSet(index: number, e: EAdapter): EAdapter {
        this.ensureSafety()
        return super.doSet(index, e)
    }

    protected doAdd(e: EAdapter): void {
        this.ensureSafety()
        super.doAdd(e)
    }

    protected doAddAll(c: Collection<EAdapter>): boolean {
        this.ensureSafety()
        return super.doAddAll(c)
    }

    protected doInsert(index: number, e: EAdapter): void {
        this.ensureSafety()
        super.doInsert(index, e)
    }

    protected doInsertAll(index: number, c: Collection<EAdapter>): boolean {
        this.ensureSafety()
        return super.doInsertAll(index, c)
    }

    protected doMove(from: number, to: number): EAdapter {
        this.ensureSafety()
        return super.doMove(from, to)
    }

    protected doClear(): EAdapter[] {
        // the array is replaced, not changed
        this._safe = false
        return super.doClear()
    }

    protected didAdd(index: number, adapter: EAdapter): void {
        adapter.setTarget(this._notifier)
    }

    protected didRemove(index: number, adapter: EAdapter): void {
        if (this._notifier.eDeliver()) {
            adapter.notifyChanged(new AbstractENotifierNotification(this._notifier, EventType.REMOVING_ADAPTER, adapter, null, index))
        }
        adapter.unsetTarget(this._notifier)
    }

    // didSet removes the replaced adapter from the notifier and adds the new one: the replaced one kept
    // its target, and the new one got none (soft.ts audit A11)
    protected didSet(index: number, newAdapter: EAdapter, oldAdapter: EAdapter): void {
        if (newAdapter !== oldAdapter) {
            this.didRemove(index, oldAdapter)
            this.didAdd(index, newAdapter)
        }
    }

    toJSON(): any {
        return {}
    }
}

export abstract class AbstractENotifier implements ENotifier {
    protected eBasicAdapters(): EList<EAdapter> | null {
        return null
    }

    protected eBasicHasAdapters(): boolean {
        const adapters = this.eBasicAdapters()
        return adapters != null && !adapters.isEmpty()
    }

    eAdapters(): EList<EAdapter> {
        return new ImmutableEList()
    }

    eDeliver(): boolean {
        return false
    }

    eSetDeliver(_: boolean) {
        throw new Error("Unsupported operation.")
    }

    eNotificationRequired(): boolean {
        return this.eBasicHasAdapters() && this.eDeliver()
    }

    eNotify(notification: ENotification): void {
        if (this.eNotificationRequired()) {
            // the adapters when the notification is sent: an adapter may remove itself, or add or
            // remove another one, when notified. The adapters list of the library is copied on
            // write: its array is not copied per notification
            // eNotificationRequired: the adapters exist
            const adapters = this.eBasicAdapters()!
            const array = adapters instanceof AbstractENotifierList ? adapters.data() : adapters.toArray().slice()
            for (let i = 0; i < array.length; i++) {
                array[i].notifyChanged(notification)
            }
        }
    }
}
