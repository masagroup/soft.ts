// *****************************************************************************
// Copyright(c) 2021 MASA Group
//
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// *****************************************************************************

import {
    AbstractENotifier,
    AbstractNotification,
    BasicEList,
    Collection,
    ENotification,
    ENotificationChain,
    ENotifier,
    ENotifyingList,
    EStructuralFeature,
    EUnsettableList,
    EventType,
    NotificationChain
} from "./internal.js"

// the notification of a change of a list, a class of its own: a class expression in
// createNotification made a new class at each notification, which V8 could not optimize
class ListNotification<E> extends AbstractNotification {
    private _list: AbstractNotifyingList<E>

    constructor(list: AbstractNotifyingList<E>, eventType: EventType, oldValue: any, newValue: any, position: number) {
        super(eventType, oldValue, newValue, position)
        this._list = list
    }

    getFeature(): EStructuralFeature | null {
        return this._list.getFeature()
    }

    getFeatureID(): number {
        return this._list.getFeatureID()
    }

    getNotifier(): ENotifier {
        return this._list.getNotifier()
    }
}

export abstract class AbstractNotifyingList<E> extends BasicEList<E> implements ENotifyingList<E>, EUnsettableList<E> {
    // _isSet tells whether the list of an unsettable feature changed since it was created or unset
    protected _isSet: boolean = false

    constructor(iterable: Iterable<E> | ArrayLike<E> = []) {
        super(iterable, true)
    }

    // isUnsettable returns true for the list of an unsettable feature: it is set from its first
    // change until unset
    protected isUnsettable(): boolean {
        return false
    }

    // isSet returns true when the list is set (EUnsettableList): for an unsettable feature, when it
    // changed since it was created or unset, else when it is not empty.
    isSet(): boolean {
        return this.isUnsettable() ? this._isSet : !this.isEmpty()
    }

    // unset clears the list (EUnsettableList) and, for an unsettable feature, makes it unset and
    // notifies UNSET, from the old set state to false.
    unset(): void {
        // read before the clear, which sets it (soft.ts audit A09)
        const oldIsSet = this.isSet()
        this.clear()
        this._isSet = false
        if (this.isUnsettable()) {
            this.createAndDispatchNotification(null, EventType.UNSET, oldIsSet, false)
        }
    }

    protected didChange(): void {
        this._isSet = true
    }

    abstract getNotifier(): ENotifier

    abstract getFeature(): EStructuralFeature | null

    abstract getFeatureID(): number

    // isNotificationRequired reports whether the notifier of the list delivers notifications and has
    // adapters to deliver them to. It does not create the adapter list of a notifier that has none:
    // eAdapters would, and the notifier would then require notifications for every later change.
    isNotificationRequired(): boolean {
        const notifier = this.getNotifier()
        if (notifier == null) {
            return false
        }
        if (notifier instanceof AbstractENotifier) {
            return notifier.eNotificationRequired()
        }
        return notifier.eDeliver() && !notifier.eAdapters().isEmpty()
    }

    // addWithNotification adds e and returns notifications with its notification, without inverse:
    // it is the inverse of a change of e.
    addWithNotification(e: E, notifications: ENotificationChain | null): ENotificationChain | null {
        const index = this.size()
        this.performAdd(e)
        return this.createAndAddNotification(notifications, EventType.ADD, null, e, index)
    }

    // removeWithNotification removes e and returns notifications with its notification, without
    // inverse: it is the inverse of a change of e.
    removeWithNotification(e: E, notifications: ENotificationChain | null): ENotificationChain | null {
        const index = this.indexOf(e)
        if (index != -1) {
            const old = this.performRemove(index)
            return this.createAndAddNotification(notifications, EventType.REMOVE, old, null, index)
        }
        return notifications
    }

    // setWithNotification sets e at index and returns notifications with its notification,
    // without inverse.
    setWithNotification(index: number, e: E, notifications: ENotificationChain | null): ENotificationChain | null {
        const old = this.performSet(index, e)
        return this.createAndAddNotification(notifications, EventType.SET, old, e, index)
    }

    public removeAt(index: number): E {
        const oldObject = this.performRemove(index)
        let notifications: ENotificationChain | null = null
        notifications = this.inverseRemove(oldObject, notifications)
        this.createAndDispatchNotification(notifications, EventType.REMOVE, oldObject, null, index)
        return oldObject
    }

    protected inverseAdd(e: E, notifications: ENotificationChain | null): ENotificationChain | null {
        return notifications
    }

    protected inverseRemove(e: E, notifications: ENotificationChain | null): ENotificationChain | null {
        return notifications
    }

    protected doAdd(e: E): void {
        const index = this.size()
        this.performAdd(e)
        const notifications = this.inverseAdd(e, null)
        this.createAndDispatchNotification(notifications, EventType.ADD, null, e, index)
    }

    protected doAddAll(c: Collection<E>): boolean {
        return this.doInsertAll(this.size(), c)
    }

    protected doInsert(index: number, e: E) {
        this.performInsert(index, e)
        const notifications = this.inverseAdd(e, null)
        this.createAndDispatchNotification(notifications, EventType.ADD, null, e, index)
    }

    // doInsertAll inserts the elements of c at index. The elements are read once, before the
    // insertion: when c is the list itself (or a view of its array), reading it afterwards gave the
    // list after the insertion
    protected doInsertAll(index: number, c: Collection<E>): boolean {
        if (c.isEmpty()) {
            return false
        }

        const array = c.toArray()
        const elements = array === this._v ? array.slice() : array
        const result = this.performInsertAll(index, c)
        let notifications: ENotificationChain | null = new NotificationChain()
        for (const e of elements) {
            notifications = this.inverseAdd(e, notifications)
        }
        this.createAndDispatchNotificationFn(notifications, () => {
            if (elements.length == 1) {
                return this.createNotification(EventType.ADD, null, elements[0], index)
            } else {
                return this.createNotification(EventType.ADD_MANY, null, elements, index)
            }
        })
        return result
    }

    protected doSet(index: number, newObject: E): E {
        const oldObject = this.performSet(index, newObject)
        if (newObject != oldObject) {
            let notifications: ENotificationChain | null = null
            notifications = this.inverseRemove(oldObject, notifications)
            notifications = this.inverseAdd(newObject, notifications)
            this.createAndDispatchNotification(notifications, EventType.SET, oldObject, newObject, index)
        }
        return oldObject
    }

    protected doClear(): E[] {
        const oldData = this.performClear()
        if (oldData.length == 0) {
            this.createAndDispatchNotification(null, EventType.REMOVE_MANY, [], null, -1)
        } else {
            let notifications: ENotificationChain | null = new NotificationChain()
            for (const e of oldData) {
                notifications = this.inverseRemove(e, notifications)
            }
            this.createAndDispatchNotificationFn(notifications, () => {
                if (oldData.length == 1) {
                    return this.createNotification(EventType.REMOVE, oldData[0], null, 0)
                } else {
                    return this.createNotification(EventType.REMOVE_MANY, oldData, null, -1)
                }
            })
        }
        return oldData
    }

    protected doMove(from: number, to: number): E {
        const size = this.size()
        if (from < 0 || from >= size || to < 0 || to >= size) {
            throw new RangeError("Index out of bounds: from=" + from + " to=" + to + " size=" + size)
        }
        const oldObject = this.performMove(from, to)
        if (from != to) {
            this.createAndDispatchNotification(null, EventType.MOVE, from, oldObject, to)
        }
        return oldObject
    }

    // perform* change the elements, without inverse and without notification

    protected performAdd(e: E): void {
        super.doAdd(e)
    }

    protected performInsert(index: number, e: E): void {
        super.doInsert(index, e)
    }

    protected performInsertAll(index: number, c: Collection<E>): boolean {
        return super.doInsertAll(index, c)
    }

    protected performRemove(index: number): E {
        return super.removeAt(index)
    }

    protected performSet(index: number, e: E): E {
        return super.doSet(index, e)
    }

    protected performClear(): E[] {
        return super.doClear()
    }

    protected performMove(from: number, to: number): E {
        return super.doMove(from, to)
    }

    protected createNotification(eventType: EventType, oldValue: any, newValue: any, position: number = -1): AbstractNotification {
        return new ListNotification(this, eventType, oldValue, newValue, position)
    }

    protected createAndAddNotification(
        nc: ENotificationChain | null,
        eventType: EventType,
        oldValue: any,
        newValue: any,
        position: number = -1
    ): ENotificationChain | null {
        let notifications = nc
        if (this.isNotificationRequired()) {
            const notification = this.createNotification(eventType, oldValue, newValue, position)
            if (notifications != null) {
                notifications.add(notification)
            } else {
                notifications = notification as ENotificationChain
            }
        }
        return notifications
    }

    protected createAndDispatchNotification(
        notifications: ENotificationChain | null,
        eventType: EventType,
        oldValue: any,
        newValue: any,
        position: number = -1
    ): void {
        this.createAndDispatchNotificationFn(notifications, () => {
            return this.createNotification(eventType, oldValue, newValue, position)
        })
    }

    private createAndDispatchNotificationFn(notifications: ENotificationChain | null, createNotification: () => ENotification) {
        if (this.isNotificationRequired()) {
            const notification = createNotification()
            if (notifications != null) {
                notifications.add(notification)
                notifications.dispatch()
            } else {
                const notifier = this.getNotifier()
                if (notifier != null) {
                    notifier.eNotify(notification)
                }
            }
        } else {
            if (notifications != null) {
                notifications.dispatch()
            }
        }
    }
}
