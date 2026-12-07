// *****************************************************************************
// Copyright(c) 2021 MASA Group
//
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// *****************************************************************************

import {
    DeepCopy,
    DeepEqual,
    EClass,
    EDataType,
    EList,
    EObject,
    EObjectInternal,
    EResource,
    EResourceSet,
    URI,
    getPackageRegistry,
    isEObjectInternal,
    isEResolvingObjectList
} from "./internal.js"

export class EcoreUtils {
    static getEObjectID(eObject: EObject): string {
        const eClass = eObject.eClass()
        const eIDAttribute = eClass.getEIDAttribute()
        return !eIDAttribute || !eObject.eIsSet(eIDAttribute)
            ? ""
            : this.convertToString(eIDAttribute.getEAttributeType(), eObject.eGet(eIDAttribute))
    }

    static setEObjectID(eObject: EObject, id: string) {
        const eClass = eObject.eClass()
        const eIDAttribute = eClass.getEIDAttribute()
        if (!eIDAttribute) throw new Error("The object doesn't have an ID feature.")
        else if (id.length == 0) eObject.eUnset(eIDAttribute)
        else eObject.eSet(eIDAttribute, this.createFromString(eIDAttribute.getEAttributeType(), id))
    }

    static convertToString(eDataType: EDataType, value: any): string {
        // a data type belongs to a package
        const eFactory = eDataType.getEPackage()!.getEFactoryInstance()
        return eFactory.convertToString(eDataType, value)
    }

    static createFromString(eDataType: EDataType, literal: string): any {
        // a data type belongs to a package
        const eFactory = eDataType.getEPackage()!.getEFactoryInstance()
        return eFactory.createFromString(eDataType, literal)
    }

    static resolveInObject(proxy: EObject, context: EObject): EObject {
        return this.resolveInResourceSet(proxy, context?.eResource()?.eResourceSet())
    }

    static async resolveInObjectAsync(proxy: EObject, context: EObject): Promise<EObject> {
        return this.resolveInResourceSetAsync(proxy, context?.eResource()?.eResourceSet())
    }

    static resolveInResource(proxy: EObject, resource: EResource): EObject {
        return this.resolveInResourceSet(proxy, resource?.eResourceSet())
    }

    static async resolveInResourceAsync(proxy: EObject, resource: EResource): Promise<EObject> {
        return this.resolveInResourceSetAsync(proxy, resource?.eResourceSet())
    }

    // resolveInPackageRegistry resolves proxyURI in the resource of the registered package of its nsURI
    private static resolveInPackageRegistry(proxyURI: URI): EObject | null {
        const proxyURIStr = proxyURI.toString()
        const ndxHash = proxyURIStr.lastIndexOf("#")
        const ePackage = getPackageRegistry().getPackage(ndxHash != -1 ? proxyURIStr.slice(0, ndxHash) : proxyURIStr)
        const eResource = ePackage?.eResource()
        return eResource ? eResource.getEObject(ndxHash != -1 ? proxyURIStr.slice(ndxHash + 1) : "") : null
    }

    // getEObjectInResourceSet returns the object of proxyURI in resourceSet, loading its resource on
    // demand. A resource that cannot be loaded, as a missing file, resolves nothing, as EMF
    // EcoreUtil.resolve ignores the failure: the object is looked up without loading, in the part of
    // the resource that was read, and is null if the lookup fails too.
    private static getEObjectInResourceSet(proxyURI: URI, resourceSet: EResourceSet): EObject | null {
        try {
            return resourceSet.getEObject(proxyURI, true)
        } catch {
            try {
                return resourceSet.getEObject(proxyURI, false)
            } catch {
                return null
            }
        }
    }

    // getEObjectInResourceSetAsync is getEObjectInResourceSet, loading the resource asynchronously.
    private static async getEObjectInResourceSetAsync(proxyURI: URI, resourceSet: EResourceSet): Promise<EObject | null> {
        try {
            return await resourceSet.getEObjectAsync(proxyURI, true)
        } catch {
            try {
                return resourceSet.getEObject(proxyURI, false)
            } catch {
                return null
            }
        }
    }

    // a resolved object may be a proxy too: it is resolved in turn, until a proxy already met, which
    // would loop forever. A cycle of proxies resolves none of them. A proxy whose resource cannot be
    // loaded is not resolved: the last proxy reached is returned, as EMF EcoreUtil.resolve does.
    static resolveInResourceSet(proxy: EObject, resourceSet: EResourceSet | null | undefined): EObject {
        let visited: Set<EObject> | null = null
        let current = proxy
        for (;;) {
            const proxyURI = (current as EObjectInternal).eProxyURI()
            if (!proxyURI) return current
            const resolved = resourceSet ? this.getEObjectInResourceSet(proxyURI, resourceSet) : this.resolveInPackageRegistry(proxyURI)
            if (!resolved || resolved == current) return current
            if (!visited) visited = new Set<EObject>()
            visited.add(current)
            if (visited.has(resolved)) return proxy
            current = resolved
        }
    }

    static async resolveInResourceSetAsync(proxy: EObject, resourceSet: EResourceSet | null | undefined): Promise<EObject> {
        let visited: Set<EObject> | null = null
        let current = proxy
        for (;;) {
            const proxyURI = (current as EObjectInternal).eProxyURI()
            if (!proxyURI) return current
            const resolved = resourceSet
                ? await this.getEObjectInResourceSetAsync(proxyURI, resourceSet)
                : this.resolveInPackageRegistry(proxyURI)
            if (!resolved || resolved == current) return current
            if (!visited) visited = new Set<EObject>()
            visited.add(current)
            if (visited.has(resolved)) return proxy
            current = resolved
        }
    }

    static copy(eObject: EObject): EObject {
        const dc = new DeepCopy(true, true)
        const c = dc.copy(eObject)
        dc.copyReferences()
        return c
    }

    static copyAll(l: EList<EObject>): EList<EObject> {
        const dc = new DeepCopy(true, true)
        const c = dc.copyAll(l)
        dc.copyReferences()
        return c
    }

    static equals(eObj1: EObject, eObj2: EObject): boolean {
        const dE = new DeepEqual()
        return dE.equals(eObj1, eObj2)
    }

    static equalsAll(l1: EList<EObject>, l2: EList<EObject>): boolean {
        const dE = new DeepEqual()
        return dE.equalsAll(l1, l2)
    }

    static remove(eObject: EObject) {
        if (isEObjectInternal(eObject)) {
            const eContainer = eObject.eInternalContainer()
            const eFeature = eObject.eContainmentFeature()
            if (eContainer && eFeature) {
                if (eFeature.isMany()) {
                    const l = eContainer.eGet(eFeature) as EList<EObject>
                    l.remove(eObject)
                } else {
                    eContainer.eUnset(eFeature)
                }
            }
            const eResource = eObject.eInternalResource()
            if (eResource) {
                eResource.eContents().remove(eObject)
            }
        }
    }

    static getAncestor(eObject: EObject, eClass: EClass): EObject | null {
        let eCurrent: EObject | null = eObject
        while (eCurrent != null && eCurrent.eClass() != eClass) {
            eCurrent = eCurrent.eContainer()
        }
        return eCurrent
    }

    // whether eAncestor is eObject or one of its containers, false for a null eObject; as EMF,
    // the walk ends if it comes back to where it started, so a containment cycle does not make
    // it endless (it restarts from the current container every 100,000 steps for a cycle that
    // does not go through eObject)
    static isAncestor(eAncestor: EObject, eObject: EObject | null): boolean {
        if (eObject == null) return false
        if (eObject == eAncestor) return true
        let count = 0
        for (let eContainer = eObject.eContainer(); eContainer != null && eContainer != eObject; eContainer = eContainer.eContainer()) {
            if (++count > 100000) return EcoreUtils.isAncestor(eAncestor, eContainer)
            if (eContainer == eAncestor) return true
        }
        return false
    }

    static getURI(eObject: EObject): URI {
        if (eObject.eIsProxy()) {
            // a proxy has a proxy uri
            return (eObject as EObjectInternal).eProxyURI()!
        } else {
            const resource = eObject.eResource()
            if (resource) {
                // the uri of the resource, none for a resource without uri (soft.go)
                const uri = resource.getURI()
                const fragment = resource.getURIFragment(eObject)
                return uri ? uri.withFragment(fragment) : new URI({ fragment: fragment })
            } else {
                const id = EcoreUtils.getEObjectID(eObject)
                if (id.length == 0) {
                    return new URI({ fragment: "//" + EcoreUtils.getRelativeURIFragmentPath(null, eObject, false) })
                } else {
                    return new URI({ fragment: id })
                }
            }
        }
    }

    static getRelativeURIFragmentPath(ancestor: EObject | null, descendant: EObject, resolve: boolean): string {
        if (ancestor == descendant) {
            return ""
        }
        let eObject = descendant
        let eContainer = eObject.eContainer()
        const visited = new Set<EObject>()
        const paths: string[] = []
        while (eContainer != null && !visited.has(eObject)) {
            visited.add(eObject)
            // an object with a container has a containing feature
            const path = (eContainer as EObjectInternal).eURIFragmentSegment(eObject.eContainingFeature()!, eObject)
            paths.unshift(path)
            eObject = eContainer
            if (eContainer == ancestor) {
                break
            }
            eContainer = eObject.eContainer()
        }
        if (eObject != ancestor && ancestor != null) {
            throw Error("The ancestor not found")
        }
        return paths.join("/")
    }

    static resolveAllInResourceSet(resourceSet: EResourceSet) {
        for (const resource of resourceSet.getResources()) this.resolveAllInResource(resource)
    }

    static resolveAllInResource(resource: EResource) {
        for (const object of resource.eContents()) this.resolveAll(object)
    }

    static resolveAll(eObject: EObject) {
        this.resolveCrossReferences(eObject)
        for (const child of eObject.eAllContents()) this.resolveCrossReferences(child)
    }

    private static resolveCrossReferences(eObject: EObject) {
        for (const _ of eObject.eCrossReferences()) {
            // The loop resolves the cross references by visiting them.
        }
    }

    static async resolveAllInResourceSetAsync(resourceSet: EResourceSet): Promise<void> {
        const promises: Promise<void>[] = []
        for (const resource of resourceSet.getResources()) promises.push(this.resolveAllInResourceAsync(resource))
        await Promise.all(promises)
    }

    static async resolveAllInResourceAsync(resource: EResource): Promise<void> {
        const promises: Promise<void>[] = []
        for (const object of resource.eContents()) promises.push(this.resolveAllAsync(object))
        await Promise.all(promises)
    }

    static async resolveAllAsync(eObject: EObject): Promise<void> {
        const promises = [this.resolveCrossReferencesAsync(eObject)]
        for (const child of eObject.eAllContents()) promises.push(this.resolveCrossReferencesAsync(child))
        await Promise.all(promises)
    }

    private static async resolveCrossReferencesAsync(eObject: EObject): Promise<void> {
        const eClass = eObject.eClass()
        const eFeatures = eClass.getECrossReferenceFeatures()
        for (const eFeature of eFeatures) {
            if (eObject.eIsSet(eFeature)) {
                if (eFeature.isMany()) {
                    const promises: Promise<{ index: number; oldValue: EObject; newValue: EObject }>[] = []
                    const list = eObject.eGetResolve(eFeature, false) as EList<EObject>
                    for (let i = 0; i < list.size(); i++) {
                        const oldValue = list.get(i)
                        if (oldValue?.eIsProxy()) {
                            promises.push(
                                EcoreUtils.resolveInObjectAsync(oldValue, eObject).then((newValue: EObject) => ({
                                    index: i,
                                    oldValue: oldValue,
                                    newValue: newValue
                                }))
                            )
                        }
                    }
                    // the proxies are replaced as reading them does: no inverse but for a containment,
                    // a RESOLVE notification, at the index the proxy has after the wait (soft.ts audit A03)
                    const resolvingList = eObject.eGetResolve(eFeature, true)
                    for (const resolve of await Promise.all(promises)) {
                        if (resolve.newValue == resolve.oldValue || !isEResolvingObjectList<EObject>(resolvingList)) {
                            continue
                        }
                        let index = resolve.index
                        if (index >= list.size() || list.get(index) != resolve.oldValue) {
                            index = list.indexOf(resolve.oldValue)
                        }
                        if (index >= 0) {
                            resolvingList.resolveAt(index, resolve.oldValue, resolve.newValue)
                        }
                    }
                } else {
                    await eObject.eGetResolveAsync(eFeature, true)
                }
            }
        }
    }
}
