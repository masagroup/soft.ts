// *****************************************************************************
// Copyright(c) 2021 MASA Group
//
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// *****************************************************************************

import {
    AbstractEList,
    AbstractNotifyingList,
    Collection,
    EList,
    ENotificationChain,
    ENotifier,
    ENotifyingList,
    EObject,
    checkSameImplementation,
    EObjectInternal,
    EObjectList,
    EOPPOSITE_FEATURE_BASE,
    EReference,
    EStructuralFeature,
    EventType,
    isEcorePackageReady,
    isEReference
} from "./internal.js"

export class BasicEObjectList<O extends EObject> extends AbstractNotifyingList<O> implements EObjectList<O>, ENotifyingList<O> {
    // the unresolved view of a list with proxies: a static class, made once, which reads the
    // private members of its list
    private static readonly UnResolvedList = class<T extends EObject>
        extends AbstractEList<T>
        implements EObjectList<T>, ENotifyingList<T>
    {
        constructor(private _delegate: BasicEObjectList<T>) {
            super(true)
        }

        getNotifier(): ENotifier {
            return this._delegate.getNotifier()
        }

        getFeature(): EStructuralFeature | null {
            return this._delegate.getFeature()
        }

        getFeatureID(): number {
            return this._delegate.getFeatureID()
        }

        getUnResolvedList(): EList<T> {
            return this
        }

        addWithNotification(o: T, notifications: ENotificationChain | null): ENotificationChain | null {
            return this._delegate.addWithNotification(o, notifications)
        }

        removeWithNotification(o: T, notifications: ENotificationChain | null): ENotificationChain | null {
            const index = this._delegate._v.indexOf(o)
            if (index != -1) {
                const old = this._delegate.performRemove(index)
                return this._delegate.createAndAddNotification(notifications, EventType.REMOVE, old, null, index)
            }
            return notifications
        }

        setWithNotification(index: number, o: T, notifications: ENotificationChain | null): ENotificationChain | null {
            return this._delegate.setWithNotification(index, o, notifications)
        }

        size(): number {
            return this._delegate.size()
        }

        toArray(): T[] {
            return this._delegate._v
        }

        indexOf(o: T): number {
            return this._delegate._v.indexOf(o)
        }

        removeAt(index: number): T {
            return this._delegate.removeAt(index)
        }

        moveTo(from: number, to: number): T {
            return this._delegate.moveTo(from, to)
        }

        clear(): void {
            this._delegate.clear()
        }

        protected doGet(index: number): T {
            return this._delegate._v[index]
        }

        protected doAdd(o: T): void {
            this._delegate.add(o)
        }

        protected doAddAll(c: Collection<T>): boolean {
            return this._delegate.addAll(c)
        }

        protected doInsert(index: number, o: T): void {
            this._delegate.insert(index, o)
        }

        protected doInsertAll(index: number, c: Collection<T>): boolean {
            return this._delegate.insertAll(index, c)
        }

        protected doSet(index: number, o: T): T {
            return this._delegate.doSet(index, o)
        }
    }

    private _owner: EObjectInternal
    private _featureID: number
    private _inverseFeatureID: number
    // undefined until computed, null when the feature has no opposite
    private _oppositeFeature: EReference | null | undefined = undefined
    private _containment: boolean
    private _inverse: boolean
    private _opposite: boolean
    private _proxies: boolean
    private _unset: boolean

    constructor(
        owner: EObjectInternal,
        featureID: number,
        inverseFeatureID: number,
        containment: boolean,
        inverse: boolean,
        opposite: boolean,
        proxies: boolean,
        unset: boolean
    ) {
        super()
        this._owner = owner
        this._featureID = featureID
        this._inverseFeatureID = inverseFeatureID
        this._containment = containment
        this._inverse = inverse
        this._opposite = opposite
        this._proxies = proxies
        this._unset = unset
    }

    getNotifier(): ENotifier {
        return this._owner
    }

    protected isUnsettable(): boolean {
        return this._unset
    }

    getFeature(): EStructuralFeature | null {
        return this._owner != null ? this._owner.eClass().getEStructuralFeature(this._featureID) : null
    }

    getFeatureID(): number {
        return this._featureID
    }

    // getUnResolvedList returns a view of the list whose elements are not resolved: it reads and
    // changes the elements of this list.
    getUnResolvedList(): EList<O> {
        return this._proxies ? new BasicEObjectList.UnResolvedList<O>(this) : this
    }

    // contains tells whether o is in the list. As EMF EcoreEList.contains, a list of more than 4
    // objects answers without scanning its elements when the object tells it: the elements of a
    // containment list are the objects whose container is the owner through the feature of the list,
    // and the elements of a list whose opposite is single valued are the objects whose opposite is
    // the owner. add and insert call it on each element of a unique list.
    contains(o: O): boolean {
        if (this._v.length > 4 && o != null) {
            const contains = this.containsFromObject(this.forceCast<EObjectInternal>(o))
            if (contains !== undefined) return contains
        }
        return this.indexOf(o) != -1
    }

    // containsFromObject tells whether internal is in the list from the container or the opposite of
    // internal, undefined when they do not tell it and the list must be scanned: a container or an
    // opposite that is a proxy, an object of a containment proxy list directly in a resource (it may
    // be the resolution of a proxy of the list, as EMF), an object with the owner as container through
    // another id than expected, a class without the opposite, a list read while the ecore package
    // builds.
    private containsFromObject(internal: EObjectInternal): boolean | undefined {
        if (!this._inverse || !isEcorePackageReady()) return undefined
        if (this._containment) {
            const eContainer = internal.eInternalContainer() as EObjectInternal | null
            if (!eContainer) {
                return this._proxies && internal.eInternalResource() ? undefined : false
            }
            if (eContainer != this._owner) {
                return eContainer.eIsProxy() ? undefined : false
            }
            if (!this._opposite) {
                // the container ids of the containments without opposite of the owner are distinct
                return EOPPOSITE_FEATURE_BASE - internal.eInternalContainerFeatureID() == this._featureID
            }
            // the id inverseAdd gives the object, the opposite in its class
            return internal.eInternalContainerFeatureID() == this.inverseFeatureID(internal) ? true : undefined
        }
        if (!this._opposite) return undefined
        const eOpposite = this.getOppositeFeature()
        if (!eOpposite || eOpposite.isMany()) return undefined
        const featureID = internal.eClass()?.getFeatureID(eOpposite) ?? -1
        if (featureID < 0) return undefined
        const opposite = internal.eGetFromID(featureID, false, false) as EObject | null
        if (!opposite) return false
        if (opposite == this._owner) return true
        return opposite.eIsProxy() ? undefined : false
    }

    // indexOf returns the index of o, as EMF EcoreEList.indexOf: the elements are compared first,
    // then the resolutions of the proxies, which are resolved to be compared but not replaced in the
    // list. A scan, such as the contains of an add to a unique list, does not resolve the list.
    indexOf(o: O): number {
        const index = this._v.indexOf(o)
        if (index != -1 || !this._proxies) return index
        for (let i = 0; i < this._v.length; i++) {
            if (this.resolveProxy(this._v[i]) == o) return i
        }
        return -1
    }

    // remove removes o. A proxy matching o by its resolution is replaced by it first: the inverse
    // and the notification of the removal are those of the resolved object.
    remove(o: O): boolean {
        const index = this.indexOf(o)
        if (index == -1) return false
        const e = this._v[index]
        if (e != o) this.setResolved(index, e, o)
        this.removeAt(index)
        return true
    }

    // removeAll removes the elements of c, a proxy of the list matching c by its resolution. A proxy
    // is replaced by its resolution only when it is removed: the other proxies stay unresolved.
    removeAll(c: Collection<O>): boolean {
        if (!this._proxies) return super.removeAll(c)
        let modified = false
        for (let i = this._v.length; --i >= 0;) {
            const e = this._v[i]
            if (!c.contains(e)) {
                const resolved = this.resolveProxy(e)
                if (resolved == e || !c.contains(resolved)) continue
                this.setResolved(i, e, resolved)
            }
            this.removeAt(i)
            modified = true
        }
        return modified
    }

    doGet(index: number): O {
        return this.resolve(index, super.doGet(index))
    }

    toArray(): O[] {
        if (this._proxies) {
            for (let i = 0; i < this._v.length; i++) {
                this.resolve(i, this._v[i])
            }
        }
        return super.toArray()
    }

    // inverseFeatureID returns the id of the opposite feature in the class of o: it differs from
    // the id in the class declaring the opposite when that class is not the first super type of o
    private inverseFeatureID(o: EObjectInternal): number {
        const oppositeFeature = this.getOppositeFeature()
        if (oppositeFeature) {
            const featureID = o.eClass()?.getFeatureID(oppositeFeature)
            if (featureID >= 0) return featureID
        }
        return this._inverseFeatureID
    }

    // getOppositeFeature returns the opposite of the feature of the list, null when it has none
    private getOppositeFeature(): EReference | null {
        if (this._oppositeFeature === undefined) {
            const feature = this._owner.eClass()?.getEStructuralFeature(this._featureID)
            this._oppositeFeature = isEReference(feature) ? feature.getEOpposite() : null
        }
        return this._oppositeFeature
    }

    inverseAdd(o: O, notifications: ENotificationChain | null): ENotificationChain | null {
        checkSameImplementation(this._owner, o)
        const internal = this.forceCast<EObjectInternal>(o)
        if (internal != null && this._owner != null && this._inverse) {
            if (this._opposite) {
                return internal.eInverseAdd(this._owner, this.inverseFeatureID(internal), null, notifications)
            } else {
                return internal.eInverseAdd(this._owner, EOPPOSITE_FEATURE_BASE - this._featureID, null, notifications)
            }
        }
        return notifications
    }

    inverseRemove(o: O, notifications: ENotificationChain | null): ENotificationChain | null {
        const internal = this.forceCast<EObjectInternal>(o)
        if (internal != null && this._owner != null && this._inverse) {
            if (this._opposite) {
                return internal.eInverseRemove(this._owner, this.inverseFeatureID(internal), null, notifications)
            } else {
                return internal.eInverseRemove(this._owner, EOPPOSITE_FEATURE_BASE - this._featureID, null, notifications)
            }
        }
        return notifications
    }

    private forceCast<T>(input: any): T {
        return input
    }

    private resolve(index: number, object: O): O {
        const resolved = this.resolveProxy(object)
        if (resolved != object) {
            this.setResolved(index, object, resolved)
        }
        return resolved
    }

    resolveAt(index: number, proxy: O, resolved: O): boolean {
        if (resolved == proxy || index < 0 || index >= this.size() || super.doGet(index) != proxy) {
            return false
        }
        this.setResolved(index, proxy, resolved)
        return true
    }

    // setResolved replaces the proxy object at index by its resolution resolved, and notifies it
    private setResolved(index: number, object: O, resolved: O): void {
        this.performSet(index, resolved)
        let notifications: ENotificationChain | null = null
        if (this._containment) {
            notifications = this.inverseRemove(object, notifications)
            const resolvedInternal = this.forceCast<EObjectInternal>(resolved)
            if (resolvedInternal != null && resolvedInternal.eInternalContainer() == null) {
                notifications = this.inverseAdd(resolved, notifications)
            }
        }
        this.createAndDispatchNotification(notifications, EventType.RESOLVE, object, resolved, index)
    }

    private resolveProxy(o: O): O {
        return this._proxies && o.eIsProxy() ? <O>(<EObjectInternal>this._owner).eResolveProxy(o) : o
    }

    toJSON(): any {
        return {
            _featureID: this._featureID,
            _inverseFeatureID: this._inverseFeatureID,
            _containment: this._containment,
            _inverse: this._inverse,
            _opposite: this._opposite,
            _proxies: this._proxies,
            _unset: this._unset
        }
    }
}
