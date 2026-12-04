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
    BasicEDataTypeList,
    BasicEObjectList,
    BasicEObjectMap,
    checkSameImplementation,
    EClass,
    EAllContentsIterator,
    EcoreUtils,
    EDynamicProperties,
    EList,
    ENotificationChain,
    ENotifyingList,
    EObject,
    EObjectInternal,
    EOperation,
    EOPPOSITE_FEATURE_BASE,
    EReference,
    EResource,
    EStructuralFeature,
    EventType,
    getEcorePackage,
    ImmutableEList,
    isBidirectional,
    isContainer,
    isContains,
    isEAttribute,
    isEClass,
    isEList,
    isEObject,
    isEObjectInternal,
    isEObjectList,
    isEReference,
    isMapType,
    isProxy,
    isSetList,
    NIL,
    Notification,
    unsetList,
    URI
} from "./internal.js"

function isNumeric(n: any): boolean {
    return !isNaN(parseFloat(n)) && isFinite(n)
}

// eDynamicStoredValue returns the value eDynamicSet stores for newValue set to a single-valued
// feature, and the new value to notify, as EMF does: null set to an attribute of a primitive type
// (a number, a boolean...) stores no value, and notifies the default value of the feature; null set
// to a string attribute without default literal resets it to the empty string; null set to an
// unsettable feature, or to an attribute with a default literal, stores NIL in the properties that
// keep it.
function eDynamicStoredValue(properties: EDynamicProperties, feature: EStructuralFeature, newValue: any): [any, any] {
    if (newValue !== null && newValue !== undefined) {
        return [newValue, newValue]
    }
    if (isEAttribute(feature)) {
        const typeDefaultValue = feature.getEType()?.getDefaultValue() ?? null
        // a primitive cannot be null; a string, whose type has the empty string as default value,
        // can
        if (typeDefaultValue !== null && typeof typeDefaultValue !== "string") {
            return [null, feature.getDefaultValue()]
        }
        // without default literal, the default value of the feature is the one of its type: null set
        // to the feature resets it to that value
        const defaultValue = feature.getDefaultValue() ?? null
        if (!feature.isUnsettable() && defaultValue === typeDefaultValue) {
            return [null, defaultValue]
        }
    } else if (!feature.isUnsettable()) {
        return [null, null]
    }
    return [properties.eDynamicKeepsNil?.() ? NIL : null, null]
}

// eDynamicValue returns the value of a single-valued feature whose stored value is stored: null for
// NIL, the default value of the feature for no value.
function eDynamicValue(feature: EStructuralFeature, stored: any): any {
    if (stored === null || stored === undefined) {
        return eDynamicDefaultValue(feature)
    }
    return stored === NIL ? null : stored
}

// eDynamicDefaultValue returns the default value of a single-valued feature: null for a reference.
function eDynamicDefaultValue(feature: EStructuralFeature): any {
    return isEAttribute(feature) ? (feature.getDefaultValue() ?? null) : null
}

// unsetEventType returns the type of the notification of the unset of a single-valued feature:
// UNSET for an unsettable feature, else SET.
function unsetEventType(feature: EStructuralFeature): EventType {
    return feature.isUnsettable() ? EventType.UNSET : EventType.SET
}

// unhandledFeature returns the error of a static feature that no generated class handles in
// eSetFromID, eIsSetFromID or eUnsetFromID, such as an unchangeable feature: the package of a
// classifier, the derived attributes of a class. The generated classes handle their features in
// those methods, overriding them; a feature they do not handle reached AbstractEObject.
// Delegating to eSet, eIsSet or eUnset, as these methods did, called them again for the same ID:
// it recursed until the stack overflowed. EMF throws an IllegalArgumentException.
function unhandledFeature(feature: EStructuralFeature, verb: string): Error {
    return new Error("The feature '" + feature.getName() + "' cannot be " + verb)
}

export abstract class AbstractEObject extends AbstractENotifier implements EObjectInternal {
    abstract eInternalContainer(): EObject | null
    abstract eInternalResource(): EResource | null
    abstract eInternalContainerFeatureID(): number
    abstract eSetInternalContainer(container: EObject | null, containerFeatureID: number): void
    abstract eSetInternalResource(resource: EResource | null): void
    abstract eIsProxy(): boolean
    abstract eProxyURI(): URI | null
    abstract eSetProxyURI(uri: URI | null): void

    eDynamicProperties(): EDynamicProperties | null {
        return null
    }

    eClass(): EClass {
        return this.eStaticClass()
    }

    eStaticClass(): EClass {
        // the concrete classes override it: an object of no class is an EObject (soft.go)
        return getEcorePackage().getEObject()
    }

    eStaticFeatureCount(): number {
        return this.eStaticClass().getFeatureCount()
    }

    eResolveProxy(proxy: EObject): EObject {
        return EcoreUtils.resolveInObject(proxy, this)
    }

    async eResolveProxyAsync(proxy: EObject): Promise<EObject> {
        return EcoreUtils.resolveInObjectAsync(proxy, this)
    }

    eContainer(): EObject | null {
        const eContainer = this.eInternalContainer()
        if (eContainer && eContainer.eIsProxy()) {
            const resolved = this.eResolveProxy(eContainer)
            if (resolved != eContainer) {
                const notifications = this.eBasicRemoveFromContainer(null)
                const containerFeatureID = this.eInternalContainerFeatureID()
                this.eSetInternalContainer(resolved, containerFeatureID)
                if (notifications) {
                    notifications.dispatch()
                }
                if (this.eNotificationRequired() && containerFeatureID > EOPPOSITE_FEATURE_BASE) {
                    this.eNotify(new Notification(this, EventType.RESOLVE, containerFeatureID, eContainer, resolved))
                }
            }
            return resolved
        }
        return eContainer
    }

    eContainerFeatureID(): number {
        return this.eInternalContainerFeatureID()
    }

    // the resource the object is directly in, else the resource of its container. As EMF's
    // BasicEObjectImpl.eInternalResource, the containers are walked in a loop that a containment
    // cycle cannot make endless: the walk stops when it comes back to the object, and after 100,000
    // containers it starts again from the last one, in case the object leads to a cycle it is not
    // part of
    eResource(): EResource | null {
        const resource = this.eInternalResource()
        if (resource) return resource
        let count = 0
        for (let container = this.eInternalContainer(); container != null && container != this;) {
            if (++count > 100000 || !isEObjectInternal(container)) return container.eResource()
            const containerResource = container.eInternalResource()
            if (containerResource) return containerResource
            container = container.eInternalContainer()
        }
        return null
    }

    eSetResource(newResource: EResource | null, n: ENotificationChain | null): ENotificationChain | null {
        let notifications = n
        const oldResource = this.eInternalResource()
        if (oldResource && newResource) {
            const list = oldResource.eContents() as ENotifyingList<EObject>
            notifications = list.removeWithNotification(this, notifications)
            oldResource.detached(this)
        }
        const eContainer = this.eInternalContainer()
        if (eContainer) {
            // an object with a container has a containment feature
            if (this.eContainmentFeature()!.isResolveProxies()) {
                const oldContainerResource = eContainer.eResource()
                if (oldContainerResource) {
                    if (!newResource) {
                        oldContainerResource.attached(this)
                    } else if (!oldResource) {
                        oldContainerResource.detached(this)
                    }
                }
            } else {
                notifications = this.eBasicRemoveFromContainer(notifications)
                notifications = this.eBasicSetContainer(null, -1, notifications)
            }
        }
        this.eSetInternalResource(newResource)
        return notifications
    }

    eContainingFeature(): EStructuralFeature | null {
        const eContainer = this.eInternalContainer()
        if (eContainer) {
            const containerFeatureID = this.eInternalContainerFeatureID()
            if (containerFeatureID <= EOPPOSITE_FEATURE_BASE) {
                const feature = eContainer.eClass().getEStructuralFeature(EOPPOSITE_FEATURE_BASE - containerFeatureID)
                return feature
            } else {
                const reference = this.eClass().getEStructuralFeature(containerFeatureID) as EReference
                return reference.getEOpposite()
            }
        }
        return null
    }

    eContainmentFeature(): EReference | null {
        return this.eObjectContainmentFeature(this, this.eInternalContainer(), this.eInternalContainerFeatureID())
    }

    // eObjectContainmentFeature returns the containment feature of o in container: null without a
    // container, else it is found or it throws
    private eObjectContainmentFeature(o: EObject, container: EObject, containerFeatureID: number): EReference
    private eObjectContainmentFeature(o: EObject, container: EObject | null, containerFeatureID: number): EReference | null
    private eObjectContainmentFeature(o: EObject, container: EObject | null, containerFeatureID: number): EReference | null {
        if (container) {
            if (containerFeatureID <= EOPPOSITE_FEATURE_BASE) {
                const feature = container.eClass().getEStructuralFeature(EOPPOSITE_FEATURE_BASE - containerFeatureID)
                if (isEReference(feature)) {
                    return feature
                }
            } else {
                // containerFeatureID is the id of the container reference of o: the containment is its opposite
                const feature = o.eClass().getEStructuralFeature(containerFeatureID)
                if (isEReference(feature) && feature.getEOpposite()) {
                    return feature.getEOpposite()
                }
            }
            throw new Error("The containment feature could not be located")
        }
        return null
    }

    abstract eContents(): EList<EObject>
    abstract eCrossReferences(): EList<EObject>

    eAllContents(): IterableIterator<EObject> {
        return EAllContentsIterator.ofObject(this, true)
    }

    // eFeatureID returns the id of feature in the class of this object, as go does: no scan of the
    // features, and right under multiple inheritance
    eFeatureID(feature: EStructuralFeature): number {
        const featureID = this.eClass().getFeatureID(feature)
        if (featureID == -1) throw new Error("The feature '" + feature.getName() + "' is not a valid feature")
        return featureID
    }

    // eDerivedFeatureID converts the id of a feature in its container class into its id in the
    // class of this object: they differ when the container is not the first super type. The id is
    // kept when the container is not a super type of the class of this object.
    eDerivedFeatureID(container: EObject, featureID: number): number {
        const eClass = this.eClass()
        if (container == eClass || !isEClass(container)) return featureID
        const feature = container.getEStructuralFeature(featureID)
        const derivedID = feature ? eClass.getFeatureID(feature) : -1
        return derivedID != -1 ? derivedID : featureID
    }

    eOperationID(operation: EOperation): number {
        const operationID = this.eClass().getOperationID(operation)
        if (operationID == -1) throw new Error("The operation '" + operation.getName() + "' is not a valid feature")
        return operationID
    }

    eDerivedOperationID(container: EObject, operationID: number): number {
        return operationID
    }

    eGet(feature: EStructuralFeature): any {
        return this.eGetFromFeature(feature, true)
    }

    async eGetAsync(feature: EStructuralFeature): Promise<any> {
        return this.eGetFromFeatureAsync(feature, true)
    }

    eGetResolve(feature: EStructuralFeature, resolve: boolean): any {
        return this.eGetFromFeature(feature, resolve)
    }

    async eGetResolveAsync(feature: EStructuralFeature, resolve: boolean): Promise<any> {
        return this.eGetFromFeatureAsync(feature, resolve)
    }

    private eGetFromFeature(feature: EStructuralFeature, resolve: boolean): any {
        const featureID = this.eFeatureID(feature)
        if (featureID >= 0) {
            return this.eGetFromID(featureID, resolve)
        }
        throw new Error("The feature '" + feature.getName() + "' is not a valid feature")
    }

    private async eGetFromFeatureAsync(feature: EStructuralFeature, resolve: boolean): Promise<any> {
        const featureID = this.eFeatureID(feature)
        if (featureID >= 0) {
            return this.eGetFromIDAsync(featureID, resolve)
        }
        throw new Error("The feature '" + feature.getName() + "' is not a valid feature")
    }

    eGetFromID(featureID: number, resolve: boolean): any {
        const feature = this.eClass().getEStructuralFeature(featureID)
        if (!feature) {
            throw new Error("Invalid featureID: " + featureID)
        }
        const dynamicFeatureID = featureID - this.eStaticFeatureCount()
        if (dynamicFeatureID < 0) {
            return this.eGetResolve(feature, resolve)
        } else {
            const properties = this.eDynamicProperties()
            if (properties) {
                return this.eDynamicPropertiesGet(properties, feature, dynamicFeatureID, resolve)
            } else {
                throw new Error("EObject doesn't define any dynamic properties")
            }
        }
    }

    async eGetFromIDAsync(featureID: number, resolve: boolean): Promise<any> {
        const feature = this.eClass().getEStructuralFeature(featureID)
        if (!feature) {
            throw new Error("Invalid featureID: " + featureID)
        }
        const dynamicFeatureID = featureID - this.eStaticFeatureCount()
        if (dynamicFeatureID < 0) {
            return this.eGetResolveAsync(feature, resolve)
        } else {
            const properties = this.eDynamicProperties()
            if (properties) {
                return this.eDynamicPropertiesGetAsync(properties, feature, dynamicFeatureID, resolve)
            } else {
                throw new Error("EObject doesn't define any dynamic properties")
            }
        }
    }

    protected eDynamicPropertiesGet(
        properties: EDynamicProperties,
        dynamicFeature: EStructuralFeature,
        dynamicFeatureID: number,
        resolve: boolean
    ): any {
        if (isContainer(dynamicFeature)) {
            const featureID = this.eClass().getFeatureID(dynamicFeature)
            if (this.eInternalContainerFeatureID() == featureID) {
                return resolve ? this.eContainer() : this.eInternalContainer()
            }
        } else {
            let result = properties.eDynamicGet(dynamicFeatureID)
            if (result === null || result === undefined) {
                if (dynamicFeature.isMany()) {
                    if (isMapType(dynamicFeature)) {
                        result = this.eDynamicPropertiesCreateMap(dynamicFeature)
                    } else {
                        result = this.eDynamicPropertiesCreateList(dynamicFeature)
                    }
                    properties.eDynamicSet(dynamicFeatureID, result)
                } else {
                    const defaultValue = dynamicFeature.getDefaultValue()
                    if (defaultValue !== null && defaultValue !== undefined) {
                        result = defaultValue
                    }
                }
            } else if (result === NIL) {
                result = null
            } else if (resolve && isProxy(dynamicFeature)) {
                if (isEObject(result)) {
                    const oldValue = result
                    const newValue = this.eResolveProxy(oldValue)
                    result = newValue
                    if (oldValue != newValue) {
                        properties.eDynamicSet(dynamicFeatureID, newValue)
                        if (isContains(dynamicFeature)) {
                            let notifications: ENotificationChain | null = null
                            if (!isBidirectional(dynamicFeature)) {
                                const featureID = this.eClass().getFeatureID(dynamicFeature)
                                if (oldValue) {
                                    const oldObject = oldValue as EObjectInternal
                                    notifications = oldObject.eInverseRemove(this, EOPPOSITE_FEATURE_BASE - featureID, null, notifications)
                                }
                                if (newValue) {
                                    const newObject = newValue as EObjectInternal
                                    notifications = newObject.eInverseAdd(this, EOPPOSITE_FEATURE_BASE - featureID, null, notifications)
                                }
                            } else {
                                const dynamicReference = dynamicFeature as EReference
                                // bidirectional: the reference has an opposite
                                const reverseFeature = dynamicReference.getEOpposite()!
                                if (oldValue) {
                                    const oldObject = oldValue as EObjectInternal
                                    const featureID = oldObject.eClass().getFeatureID(reverseFeature)
                                    notifications = oldObject.eInverseRemove(this, featureID, null, notifications)
                                }
                                if (newValue) {
                                    const newObject = newValue as EObjectInternal
                                    const featureID = newObject.eClass().getFeatureID(reverseFeature)
                                    notifications = newObject.eInverseAdd(this, featureID, null, notifications)
                                }
                            }
                            if (notifications) {
                                notifications.dispatch()
                            }
                        }
                        if (this.eNotificationRequired()) {
                            this.eNotify(new Notification(this, EventType.RESOLVE, dynamicFeature, oldValue, newValue))
                        }
                    }
                }
            }
            // as the generated getters: a list that does not resolve its proxies
            return !resolve && dynamicFeature.isMany() && isEObjectList(result) ? result.getUnResolvedList() : result
        }
        return null
    }

    protected async eDynamicPropertiesGetAsync(
        properties: EDynamicProperties,
        dynamicFeature: EStructuralFeature,
        dynamicFeatureID: number,
        resolve: boolean
    ): Promise<any> {
        if (isContainer(dynamicFeature)) {
            const featureID = this.eClass().getFeatureID(dynamicFeature)
            if (this.eInternalContainerFeatureID() == featureID) {
                return resolve ? this.eContainer() : this.eInternalContainer()
            }
        } else {
            let result = properties.eDynamicGet(dynamicFeatureID)
            if (result === null || result === undefined) {
                if (dynamicFeature.isMany()) {
                    if (isMapType(dynamicFeature)) {
                        result = this.eDynamicPropertiesCreateMap(dynamicFeature)
                    } else {
                        result = this.eDynamicPropertiesCreateList(dynamicFeature)
                    }
                    properties.eDynamicSet(dynamicFeatureID, result)
                } else {
                    const defaultValue = dynamicFeature.getDefaultValue()
                    if (defaultValue !== null && defaultValue !== undefined) {
                        result = defaultValue
                    }
                }
            } else if (result === NIL) {
                result = null
            } else if (resolve && isProxy(dynamicFeature)) {
                if (isEObject(result)) {
                    const oldValue = result
                    const newValue = await this.eResolveProxyAsync(oldValue)
                    result = newValue
                    if (oldValue != newValue) {
                        properties.eDynamicSet(dynamicFeatureID, newValue)
                        if (isContains(dynamicFeature)) {
                            let notifications: ENotificationChain | null = null
                            if (!isBidirectional(dynamicFeature)) {
                                const featureID = this.eClass().getFeatureID(dynamicFeature)
                                if (oldValue) {
                                    const oldObject = oldValue as EObjectInternal
                                    notifications = oldObject.eInverseRemove(this, EOPPOSITE_FEATURE_BASE - featureID, null, notifications)
                                }
                                if (newValue) {
                                    const newObject = newValue as EObjectInternal
                                    notifications = newObject.eInverseAdd(this, EOPPOSITE_FEATURE_BASE - featureID, null, notifications)
                                }
                            } else {
                                const dynamicReference = dynamicFeature as EReference
                                // bidirectional: the reference has an opposite
                                const reverseFeature = dynamicReference.getEOpposite()!
                                if (oldValue) {
                                    const oldObject = oldValue as EObjectInternal
                                    const featureID = oldObject.eClass().getFeatureID(reverseFeature)
                                    notifications = oldObject.eInverseRemove(this, featureID, null, notifications)
                                }
                                if (newValue) {
                                    const newObject = newValue as EObjectInternal
                                    const featureID = newObject.eClass().getFeatureID(reverseFeature)
                                    notifications = newObject.eInverseAdd(this, featureID, null, notifications)
                                }
                            }
                            if (notifications) {
                                notifications.dispatch()
                            }
                        }
                        if (this.eNotificationRequired()) {
                            this.eNotify(new Notification(this, EventType.RESOLVE, dynamicFeature, oldValue, newValue))
                        }
                    }
                }
            }
            // as the generated getters: a list that does not resolve its proxies
            return !resolve && dynamicFeature.isMany() && isEObjectList(result) ? result.getUnResolvedList() : result
        }
        return null
    }

    // eDynamicPropertiesGetList returns the list of the many-valued dynamic feature, created if needed.
    private eDynamicPropertiesGetList(
        properties: EDynamicProperties,
        dynamicFeature: EStructuralFeature,
        dynamicFeatureID: number
    ): EList<any> {
        let list = properties.eDynamicGet(dynamicFeatureID)
        if (list === null || list === undefined) {
            list = isMapType(dynamicFeature)
                ? this.eDynamicPropertiesCreateMap(dynamicFeature)
                : this.eDynamicPropertiesCreateList(dynamicFeature)
            properties.eDynamicSet(dynamicFeatureID, list)
        }
        return list
    }

    private eDynamicPropertiesCreateMap(feature: EStructuralFeature): any {
        const eClass = feature.getEType() as EClass
        let reverseFeatureID = -1
        if (isEReference(feature)) {
            const reverseFeature = feature.getEOpposite()
            if (reverseFeature != null) {
                reverseFeatureID = reverseFeature.getFeatureID()
            }
        }
        return new BasicEObjectMap<any, any>(eClass, this, this.eClass().getFeatureID(feature), reverseFeatureID, feature.isUnsettable())
    }

    private eDynamicPropertiesCreateList(feature: EStructuralFeature): any {
        if (isEAttribute(feature)) {
            return new BasicEDataTypeList(this, this.eClass().getFeatureID(feature), feature.isUnique(), feature.isUnsettable())
        } else if (isEReference(feature)) {
            let inverse = false
            let opposite = false
            let reverseID = -1
            const reverseFeature = feature.getEOpposite()
            if (reverseFeature) {
                reverseID = reverseFeature.getFeatureID()
                inverse = true
                opposite = true
            } else if (feature.isContainment()) {
                inverse = true
                opposite = false
            }
            return new BasicEObjectList(
                this,
                this.eClass().getFeatureID(feature),
                reverseID,
                feature.isContainment(),
                inverse,
                opposite,
                feature.isResolveProxies(),
                feature.isUnsettable()
            )
        }
        return null
    }

    eSet(feature: EStructuralFeature, newValue: any): void {
        const featureID = this.eFeatureID(feature)
        if (featureID >= 0) {
            this.eSetFromID(featureID, newValue)
        } else {
            throw new Error("The feature '" + feature.getName() + "' is not a valid feature")
        }
    }

    // eSetFromID sets the value of the feature of ID featureID: a dynamic feature in the dynamic
    // properties. A static feature is set by the generated classes, which override eSetFromID: one
    // reaching this method is a feature no class sets, such as an unchangeable one, and it throws
    // (see unhandledFeature).
    eSetFromID(featureID: number, newValue: any): void {
        const feature = this.eClass().getEStructuralFeature(featureID)
        if (!feature) {
            throw new Error("Invalid featureID: " + featureID)
        }
        const dynamicFeatureID = featureID - this.eStaticFeatureCount()
        if (dynamicFeatureID < 0) {
            throw unhandledFeature(feature, "set")
        } else {
            const properties = this.eDynamicProperties()
            if (properties) {
                return this.eDynamicPropertiesSet(properties, feature, dynamicFeatureID, newValue)
            } else {
                throw new Error("EObject doesn't define any dynamic properties")
            }
        }
    }

    protected eDynamicPropertiesSet(
        properties: EDynamicProperties,
        dynamicFeature: EStructuralFeature,
        dynamicFeatureID: number,
        newValue: any
    ) {
        checkSameImplementation(this, newValue)
        if (dynamicFeature.isMany()) {
            // many: the list keeps its identity, its elements are replaced
            const list = this.eDynamicPropertiesGetList(properties, dynamicFeature, dynamicFeatureID)
            const values: any[] = newValue == null ? [] : isEList(newValue) ? [...newValue.toArray()] : Array.from(newValue)
            list.clear()
            list.addAll(new ImmutableEList(values))
        } else if (isContainer(dynamicFeature)) {
            // container
            const featureID = this.eClass().getFeatureID(dynamicFeature)
            const oldContainer = this.eInternalContainer()
            const newContainer = isEObjectInternal(newValue) ? newValue : null
            if (newContainer != oldContainer || (newContainer && this.eInternalContainerFeatureID() != featureID)) {
                // the new container must not be this object or one of its contents, as EMF: a
                // containment cycle makes eResource() overflow the stack and eAllContents() endless
                if (EcoreUtils.isAncestor(this, newContainer)) {
                    throw new Error("Recursive containment not allowed")
                }
                let notifications: ENotificationChain | null = null
                if (oldContainer) {
                    notifications = this.eBasicRemoveFromContainer(notifications)
                }
                if (newContainer) {
                    // a container reference is the opposite of a containment
                    const reverseFeature = (dynamicFeature as EReference).getEOpposite()!
                    const featureID = newContainer.eClass().getFeatureID(reverseFeature)
                    notifications = newContainer.eInverseAdd(this, featureID, null, notifications)
                }
                notifications = this.eBasicSetContainer(newContainer, featureID, notifications)
                if (notifications) {
                    notifications.dispatch()
                }
            } else if (this.eNotificationRequired()) {
                this.eNotify(new Notification(this, EventType.SET, dynamicFeature, newValue, newValue))
            }
        } else if (isBidirectional(dynamicFeature) || isContains(dynamicFeature)) {
            // inverse - opposite
            const oldStored = properties.eDynamicGet(dynamicFeatureID)
            const oldValue = oldStored === NIL ? null : oldStored
            const [newStored] = eDynamicStoredValue(properties, dynamicFeature, newValue)
            // null set to an unset unsettable reference sets it: it has no inverse to update
            if (oldValue != newValue || oldStored != newStored) {
                let notifications: ENotificationChain | null = null
                const oldObject = isEObjectInternal(oldValue) ? oldValue : null
                const newObject = isEObjectInternal(newValue) ? newValue : null

                if (!isBidirectional(dynamicFeature)) {
                    const featureID = this.eClass().getFeatureID(dynamicFeature)
                    if (oldObject) {
                        notifications = oldObject.eInverseRemove(this, EOPPOSITE_FEATURE_BASE - featureID, null, notifications)
                    }
                    if (newObject) {
                        notifications = newObject.eInverseAdd(this, EOPPOSITE_FEATURE_BASE - featureID, null, notifications)
                    }
                } else {
                    const dynamicReference = dynamicFeature as EReference
                    // bidirectional: the reference has an opposite
                    const reverseFeature = dynamicReference.getEOpposite()!
                    if (oldObject) {
                        const featureID = oldObject.eClass().getFeatureID(reverseFeature)
                        notifications = oldObject.eInverseRemove(this, featureID, null, notifications)
                    }
                    if (newObject) {
                        const featureID = newObject.eClass().getFeatureID(reverseFeature)
                        notifications = newObject.eInverseAdd(this, featureID, null, notifications)
                    }
                }
                // basic set
                properties.eDynamicSet(dynamicFeatureID, newStored)

                // create notification
                if (this.eNotificationRequired()) {
                    const notification = new Notification(this, EventType.SET, dynamicFeature, oldValue, newValue)
                    if (notifications) {
                        notifications.add(notification)
                    } else {
                        notifications = notification
                    }
                }

                // notify
                if (notifications) {
                    notifications.dispatch()
                }
            } else if (this.eNotificationRequired()) {
                // the current value: no inverse to update, but the "touch" SET is notified, as EMF
                // InternalSettingDelegateSingleEObject.dynamicSet and the dynamic attributes
                this.eNotify(new Notification(this, EventType.SET, dynamicFeature, oldValue, newValue))
            }
        } else {
            // basic set
            const oldStored = properties.eDynamicGet(dynamicFeatureID)
            const [newStored, notifiedValue] = eDynamicStoredValue(properties, dynamicFeature, newValue)
            properties.eDynamicSet(dynamicFeatureID, newStored)

            // notify
            if (this.eNotificationRequired()) {
                this.eNotify(new Notification(this, EventType.SET, dynamicFeature, eDynamicValue(dynamicFeature, oldStored), notifiedValue))
            }
        }
    }

    eIsSet(feature: EStructuralFeature): boolean {
        const featureID = this.eFeatureID(feature)
        if (featureID >= 0) {
            return this.eIsSetFromID(featureID)
        }
        throw new Error("The feature '" + feature.getName() + "' is not a valid feature")
    }

    // eIsSetFromID returns true when the feature of ID featureID is set: a dynamic feature in the
    // dynamic properties. The generated classes answer for a static feature by overriding
    // eIsSetFromID: one reaching this method throws (see unhandledFeature).
    eIsSetFromID(featureID: number): boolean {
        const feature = this.eClass().getEStructuralFeature(featureID)
        if (!feature) {
            throw new Error("Invalid featureID: " + featureID)
        }
        const dynamicFeatureID = featureID - this.eStaticFeatureCount()
        if (dynamicFeatureID < 0) {
            throw unhandledFeature(feature, "checked")
        } else {
            const properties = this.eDynamicProperties()
            if (properties) {
                return this.eDynamicPropertiesIsSet(properties, feature, dynamicFeatureID)
            } else {
                throw new Error("EObject doesn't define any dynamic properties")
            }
        }
    }

    protected eDynamicPropertiesIsSet(
        properties: EDynamicProperties,
        dynamicFeature: EStructuralFeature,
        dynamicFeatureID: number
    ): boolean {
        if (isContainer(dynamicFeature)) {
            const featureID = this.eClass().getFeatureID(dynamicFeature)
            return this.eInternalContainerFeatureID() == featureID && this.eInternalContainer() != null
        } else if (
            !(properties.eDynamicIsSet ? properties.eDynamicIsSet(dynamicFeatureID) : properties.eDynamicGet(dynamicFeatureID) != null)
        ) {
            return false
        } else if (dynamicFeature.isMany()) {
            // the list of a many feature is created by its first read: as in EMF, its list tells
            // whether it is set, not its existence
            const list = properties.eDynamicGet(dynamicFeatureID)
            if (isEList(list)) {
                return isSetList(list)
            }
        }
        return true
    }

    eUnset(feature: EStructuralFeature): void {
        const featureID = this.eFeatureID(feature)
        if (featureID >= 0) {
            this.eUnsetFromID(featureID)
        } else {
            throw new Error("The feature '" + feature.getName() + "' is not a valid feature")
        }
    }

    // eUnsetFromID unsets the feature of ID featureID: a dynamic feature in the dynamic properties.
    // A static feature is unset by the generated classes, which override eUnsetFromID: one reaching
    // this method throws (see unhandledFeature).
    eUnsetFromID(featureID: number): void {
        const feature = this.eClass().getEStructuralFeature(featureID)
        if (!feature) {
            throw new Error("Invalid featureID: " + featureID)
        }
        const dynamicFeatureID = featureID - this.eStaticFeatureCount()
        if (dynamicFeatureID < 0) {
            throw unhandledFeature(feature, "unset")
        } else {
            const properties = this.eDynamicProperties()
            if (properties) {
                this.eDynamicPropertiesUnset(properties, feature, dynamicFeatureID)
            } else {
                throw new Error("EObject doesn't define any dynamic properties")
            }
        }
    }

    protected eDynamicPropertiesUnset(properties: EDynamicProperties, dynamicFeature: EStructuralFeature, dynamicFeatureID: number) {
        if (dynamicFeature.isMany()) {
            // many: as EMF, the list keeps its identity and is unset: emptied, which updates the
            // containment and the opposites of its elements and notifies, and for an unsettable
            // feature made unset
            unsetList(this.eDynamicPropertiesGetList(properties, dynamicFeature, dynamicFeatureID))
        } else if (isContainer(dynamicFeature)) {
            if (this.eInternalContainer()) {
                const featureID = this.eClass().getFeatureID(dynamicFeature)
                let notifications = this.eBasicRemoveFromContainer(null)
                notifications = this.eBasicSetContainer(null, featureID, notifications)
                if (notifications) {
                    notifications.dispatch()
                }
            } else if (this.eNotificationRequired()) {
                this.eNotify(new Notification(this, EventType.SET, dynamicFeature, null, null))
            }
        } else if (isBidirectional(dynamicFeature) || isContains(dynamicFeature)) {
            // inverse - opposite
            const oldStored = properties.eDynamicGet(dynamicFeatureID)
            const oldValue = oldStored === NIL || oldStored === undefined ? null : oldStored
            let notifications: ENotificationChain | null = null
            if (isEObjectInternal(oldValue)) {
                if (!isBidirectional(dynamicFeature)) {
                    const featureID = this.eClass().getFeatureID(dynamicFeature)
                    notifications = oldValue.eInverseRemove(this, EOPPOSITE_FEATURE_BASE - featureID, null, notifications)
                } else {
                    // bidirectional: the reference has an opposite
                    const reverseFeature = (dynamicFeature as EReference).getEOpposite()!
                    const featureID = oldValue.eClass().getFeatureID(reverseFeature)
                    notifications = oldValue.eInverseRemove(this, featureID, null, notifications)
                }
            }
            // basic unset
            properties.eDynamicUnset(dynamicFeatureID)

            // create notification: UNSET for an unsettable feature, else SET, as EMF
            if (this.eNotificationRequired()) {
                const notification = new Notification(this, unsetEventType(dynamicFeature), dynamicFeature, oldValue, null)
                if (notifications) {
                    notifications.add(notification)
                } else {
                    notifications = notification
                }
            }

            // notify
            if (notifications) {
                notifications.dispatch()
            }
        } else {
            const oldStored = properties.eDynamicGet(dynamicFeatureID)
            properties.eDynamicUnset(dynamicFeatureID)
            // as EMF: UNSET for an unsettable feature, else SET, to the default value of the feature
            if (this.eNotificationRequired()) {
                this.eNotify(
                    new Notification(
                        this,
                        unsetEventType(dynamicFeature),
                        dynamicFeature,
                        eDynamicValue(dynamicFeature, oldStored),
                        eDynamicDefaultValue(dynamicFeature)
                    )
                )
            }
        }
    }

    eInvoke(operation: EOperation, args: EList<any>): any {
        const operationID = this.eOperationID(operation)
        if (operationID >= 0) {
            return this.eInvokeFromID(operationID, args)
        }
        throw new Error("The operation '" + operation.getName() + "' is not a valid operation")
    }

    eInvokeFromID(operationID: number, args: EList<any>): any {
        const operation = this.eClass().getEOperation(operationID)
        if (!operation) {
            throw new Error("Invalid operationID: " + operationID)
        }
    }

    eInverseAdd(otherEnd: EObject, featureID: number, baseClass: EClass | null, n: ENotificationChain | null): ENotificationChain | null {
        let notifications = n
        if (featureID >= 0) {
            return this.eBasicInverseAdd(otherEnd, baseClass ? this.eDerivedFeatureID(baseClass, featureID) : featureID, notifications)
        } else {
            notifications = this.eBasicRemoveFromContainer(notifications)
            return this.eBasicSetContainer(otherEnd, featureID, notifications)
        }
    }

    eBasicInverseAdd(otherEnd: EObject, featureID: number, notifications: ENotificationChain | null): ENotificationChain | null {
        const feature = this.eClass().getEStructuralFeature(featureID)
        const dynamicFeatureID = featureID - this.eStaticFeatureCount()
        if (dynamicFeatureID >= 0) {
            const properties = this.eDynamicProperties()
            if (properties) {
                // featureID is the id of a feature of the class of this object
                return this.eDynamicPropertiesInverseAdd(properties, otherEnd, feature!, dynamicFeatureID, notifications)
            } else {
                throw new Error("EObject doesn't define any dynamic properties")
            }
        }
        return notifications
    }

    protected eDynamicPropertiesInverseAdd(
        properties: EDynamicProperties,
        otherEnd: EObject,
        dynamicFeature: EStructuralFeature,
        dynamicFeatureID: number,
        notifications: ENotificationChain | null
    ): ENotificationChain | null {
        if (dynamicFeature.isMany()) {
            const list = this.eDynamicPropertiesGetList(properties, dynamicFeature, dynamicFeatureID) as ENotifyingList<EObject>
            return list.addWithNotification(otherEnd, notifications)
        } else if (isContainer(dynamicFeature)) {
            let msgs = notifications
            if (this.eInternalContainer()) {
                msgs = this.eBasicRemoveFromContainer(msgs)
            }
            const featureID = this.eClass().getFeatureID(dynamicFeature)
            return this.eBasicSetContainer(otherEnd, featureID, msgs)
        } else {
            // inverse - opposite
            const oldStored = properties.eDynamicGet(dynamicFeatureID)
            const oldValue = oldStored === NIL ? null : oldStored
            const oldObject = isEObjectInternal(oldValue) ? oldValue : null
            if (oldObject) {
                if (isContains(dynamicFeature)) {
                    const featureID = this.eClass().getFeatureID(dynamicFeature)
                    notifications = oldObject.eInverseRemove(this, EOPPOSITE_FEATURE_BASE - featureID, null, notifications)
                } else if (isBidirectional(dynamicFeature)) {
                    const dynamicReference = dynamicFeature as EReference
                    // bidirectional: the reference has an opposite
                    const reverseFeature = dynamicReference.getEOpposite()!
                    const featureID = oldObject.eClass().getFeatureID(reverseFeature)
                    notifications = oldObject.eInverseRemove(this, featureID, null, notifications)
                }
            }

            // set current value
            properties.eDynamicSet(dynamicFeatureID, otherEnd)

            // create notification
            if (this.eNotificationRequired()) {
                const notification = new Notification(this, EventType.SET, dynamicFeature, oldValue, otherEnd)
                if (notifications) {
                    notifications.add(notification)
                } else {
                    notifications = notification
                }
            }
        }
        return notifications
    }

    eInverseRemove(
        otherEnd: EObject,
        featureID: number,
        baseClass: EClass | null,
        notifications: ENotificationChain | null
    ): ENotificationChain | null {
        return featureID >= 0
            ? this.eBasicInverseRemove(otherEnd, baseClass ? this.eDerivedFeatureID(baseClass, featureID) : featureID, notifications)
            : this.eBasicSetContainer(null, featureID, notifications)
    }

    eBasicInverseRemove(otherEnd: EObject, featureID: number, notifications: ENotificationChain | null): ENotificationChain | null {
        const feature = this.eClass().getEStructuralFeature(featureID)
        const dynamicFeatureID = featureID - this.eStaticFeatureCount()
        if (dynamicFeatureID >= 0) {
            const properties = this.eDynamicProperties()
            if (properties) {
                // featureID is the id of a feature of the class of this object
                return this.eDynamicPropertiesInverseRemove(properties, otherEnd, feature!, dynamicFeatureID, notifications)
            } else {
                throw new Error("EObject doesn't define any dynamic properties")
            }
        }
        return notifications
    }

    protected eDynamicPropertiesInverseRemove(
        properties: EDynamicProperties,
        otherEnd: EObject,
        dynamicFeature: EStructuralFeature,
        dynamicFeatureID: number,
        notifications: ENotificationChain | null
    ): ENotificationChain | null {
        if (dynamicFeature.isMany()) {
            const value = properties.eDynamicGet(dynamicFeatureID)
            if (value) {
                const list = value as ENotifyingList<EObject>
                return list.removeWithNotification(otherEnd, notifications)
            }
        } else if (isContainer(dynamicFeature)) {
            const featureID = this.eClass().getFeatureID(dynamicFeature)
            return this.eBasicSetContainer(null, featureID, notifications)
        } else {
            const oldStored = properties.eDynamicGet(dynamicFeatureID)
            const oldValue = oldStored === NIL ? null : oldStored
            properties.eDynamicUnset(dynamicFeatureID)

            // create notification: UNSET for an unsettable feature, else SET, as EMF
            if (this.eNotificationRequired()) {
                const notification = new Notification(this, unsetEventType(dynamicFeature), dynamicFeature, oldValue, null)
                if (notifications) {
                    notifications.add(notification)
                } else {
                    notifications = notification
                }
            }
        }
        return notifications
    }

    protected eBasicSetContainer(
        newContainer: EObject | null,
        newContainerFeatureID: number,
        n: ENotificationChain | null
    ): ENotificationChain | null {
        checkSameImplementation(newContainer, this)
        let notifications = n
        let oldResource = this.eInternalResource()
        const oldContainer = this.eInternalContainer()
        const oldContainerFeatureID = this.eInternalContainerFeatureID()

        let newResource: EResource | null = null
        if (oldResource) {
            if (newContainer && !this.eObjectContainmentFeature(this, newContainer, newContainerFeatureID).isResolveProxies()) {
                const list = oldResource.eContents() as ENotifyingList<EObject>
                notifications = list.removeWithNotification(this, notifications)
                this.eSetInternalResource(null)
                newResource = newContainer.eResource()
            } else {
                oldResource = null
            }
        } else {
            if (oldContainer) {
                oldResource = oldContainer.eResource()
            }
            if (newContainer) {
                newResource = newContainer.eResource()
            }
        }

        if (oldResource && oldResource != newResource) {
            oldResource.detached(this)
        }

        if (newResource && newResource != oldResource) {
            newResource.attached(this)
        }

        // internal set
        this.eSetInternalContainer(newContainer, newContainerFeatureID)

        // notification
        if (this.eNotificationRequired()) {
            if (oldContainer != null && oldContainerFeatureID >= 0 && oldContainerFeatureID != newContainerFeatureID) {
                const notification = new Notification(this, EventType.SET, oldContainerFeatureID, oldContainer, null)
                if (notifications != null) {
                    notifications.add(notification)
                } else {
                    notifications = notification
                }
            }
            if (newContainerFeatureID >= 0) {
                const notification = new Notification(
                    this,
                    EventType.SET,
                    newContainerFeatureID,
                    oldContainerFeatureID == newContainerFeatureID ? oldContainer : null,
                    newContainer
                )
                if (notifications != null) {
                    notifications.add(notification)
                } else {
                    notifications = notification
                }
            }
        }
        return notifications
    }

    protected eBasicRemoveFromContainer(notifications: ENotificationChain | null): ENotificationChain | null {
        if (this.eInternalContainerFeatureID() >= 0) return this.eBasicRemoveFromContainerFeature(notifications)
        else {
            const eContainer = this.eInternalContainer()
            if (isEObjectInternal(eContainer))
                return eContainer.eInverseRemove(this, EOPPOSITE_FEATURE_BASE - this.eInternalContainerFeatureID(), null, notifications)
        }
        return notifications
    }

    protected eBasicRemoveFromContainerFeature(notifications: ENotificationChain | null): ENotificationChain | null {
        const feature = this.eClass().getEStructuralFeature(this.eInternalContainerFeatureID())
        if (isEReference(feature)) {
            const inverseFeature = feature.getEOpposite()
            if (inverseFeature) {
                const eContainer = this.eInternalContainer()
                if (isEObjectInternal(eContainer)) {
                    // the id of the opposite in the class of the container
                    const featureID = eContainer.eClass()?.getFeatureID(inverseFeature) ?? -1
                    return eContainer.eInverseRemove(this, featureID >= 0 ? featureID : inverseFeature.getFeatureID(), null, notifications)
                }
            }
        }
        return notifications
    }

    // eObjectForFragmentSegment returns the object a segment of a fragment designates, null for
    // none: a segment without '@', an unknown feature, a position that is not a natural number or
    // out of the list, or a value that is not an object. A proxy with such a fragment then stays a
    // proxy, as in EMF (soft.go audit A04/D03).
    eObjectForFragmentSegment(uriSegment: string): EObject | null {
        if (uriSegment.length == 0 || uriSegment[0] != "@") {
            return null
        }
        const eClass = this.eClass()
        const index = uriSegment.lastIndexOf(".")
        if (index != -1 && isNumeric(uriSegment.charAt(uriSegment.length - 1))) {
            const position = uriSegment.slice(index + 1)
            if (!/^[0-9]+$/.test(position)) {
                return null
            }
            const pos = parseInt(position)
            const eFeature = eClass.getEStructuralFeatureFromName(uriSegment.slice(1, index))
            if (!eFeature) {
                return null
            }
            const list = this.eGetResolve(eFeature, false)
            if (isEList(list) && pos < list.size()) {
                const value = list.get(pos)
                return isEObject(value) ? value : null
            }
            return null
        }
        const eFeature = eClass.getEStructuralFeatureFromName(uriSegment.slice(1))
        if (!eFeature) {
            return null
        }
        const value = this.eGetResolve(eFeature, false)
        return isEObject(value) ? value : null
    }

    eURIFragmentSegment(feature: EStructuralFeature, o: EObject): string {
        let s = "@"
        s += feature.getName()
        if (feature.isMany()) {
            const v = this.eGetResolve(feature, false)
            const i = (v as EList<EObject>).indexOf(o)
            s += "." + i.toString()
        }
        return s
    }
}
