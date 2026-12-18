"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
    ArrowRight, Banknote, Bell, Check, ChevronDown,
    Trash2, ChevronUp, Clock, Crosshair, LocateFixed,
    Map as MapIcon, MapPin, Minimize2, Minus, Navigation, Plus, Radio, Route as RouteIcon,
    ShieldCheck, Star, UserRound, Users, Volume2, VolumeX, X, Car, Menu, MessageCircle,
    ChevronRight, Package, ShoppingBag, ArrowLeft, Briefcase, House, CircleHelp,
} from "lucide-react";
import { Geolocation } from "@capacitor/geolocation";
import AuthGuard from "@/components/AuthGuard";
import { useLanguage } from "@/components/i18n/LanguageProvider";
import { useSay } from "@/components/i18n/useSay";
import { useAuth } from "@/context/AuthContext";
import { useActionDialog } from "@/components/ActionDialog";
import { getRealtimeSocket } from "@/lib/socket";
import { BRAND } from "@/config/brand";
import DriverRating from "@/components/DriverRating";
import DriverProfileCard from "@/components/DriverProfileCard";
import RideJourneyExperience from "@/components/RideJourneyExperience";
import { apiRequest } from "@/lib/api";
import { getSuggestedFare } from "@/lib/pricingService";
import {
    reverseGeocode,
    searchLocations,
    calculateRoute,
    placeDistanceKm,
} from "@/lib/locationService";
import RideMap from "@/components/RideMap";
import ParcelActivityBar from "@/components/ParcelActivityBar";
import { useLiveDriverLocation } from "@/hooks/useLiveDriverLocation";
import { useVisibleViewport, visibleViewportSurfaceStyle } from "@/hooks/useVisibleViewport";
import { useNearbyDrivers } from "@/hooks/useNearbyDrivers";
import { useRideUnreadMessages } from "@/hooks/useRideUnreadMessages";
import RideChat from "@/components/RideChat";
import MobileBottomNav from "@/components/MobileBottomNav";
import { PickupLocationSearch } from "@/components/PassengerBookingExperience";
import RideStopsEditor from "@/components/RideStopsEditor";
import { getMyPurchaseOrders, getPurchaseOffers } from "@/lib/purchaseService";
import { purchaseStatusMeta } from "@/components/order/PurchaseTimeline";
import {
    isActive as isParcelActive,
    statusMeta as parcelStatusMeta,
} from "@/components/parcel/parcelUi";
import {
    VEHICLES, describeDriver, formatArrival, formatClock, formatPKR, getInitials, getVehicle, placeLabel,
} from "@/lib/rideDisplay";

const SEARCHING_STATUSES = ["REQUESTED", "SEARCHING", "BIDDING"];

const calculateWaitingCharge = (seconds, freeMinutes, rate) =>
    Math.max(0, Math.ceil(seconds / 60) - freeMinutes) * rate;
const ASSIGNED_STATUSES = ["DRIVER_SELECTED", "DRIVER_EN_ROUTE", "DRIVER_ARRIVED", "TRIP_STARTED"];
const FARE_STEP = 10;
const DEFAULT_OFFER_WINDOW_MS = 60000;
const LONG_SEARCH_MS = 45000;
const FLOATING_SHADOW = "shadow-[0_6px_24px_rgba(17,17,17,0.12)]";

function LocateButton({ onClick, locating }) {
    return (
        <button
            type="button"
            aria-label="Locate me"
            onClick={onClick}
            disabled={locating}
            className={`flex h-14 w-14 items-center justify-center rounded-full border border-pd-line bg-pd-surface text-pd-accent-text transition-transform active:scale-95 disabled:opacity-60 ${FLOATING_SHADOW}`}
        >
            <LocateFixed size={24} className={locating ? "animate-pulse" : ""} />
        </button>
    );
}

const MOTION_STYLES = `
@keyframes rx-indeterminate { 0% { transform: translateX(-110%); } 100% { transform: translateX(260%); } }
@keyframes rx-radar { 0% { transform: scale(0.55); opacity: 0.75; } 100% { transform: scale(2.3); opacity: 0; } }
@keyframes rx-slide-up { from { opacity: 0; transform: translateY(18px); } to { opacity: 1; transform: none; } }
@keyframes rx-slide-down { from { opacity: 0; transform: translateY(-14px); } to { opacity: 1; transform: none; } }
@keyframes rx-shimmer { 0% { background-position: -200% 0; } 100% { background-position: 200% 0; } }
@keyframes rx-sheet-in { from { transform: translateY(40px); opacity: 0; } to { transform: none; opacity: 1; } }
.rx-indeterminate { animation: rx-indeterminate 1.6s cubic-bezier(.4,0,.2,1) infinite; }
.rx-radar { animation: rx-radar 2.4s cubic-bezier(0,0,.2,1) infinite; }
.rx-radar-delay { animation-delay: 1.2s; }
.rx-slide-up { animation: rx-slide-up .38s cubic-bezier(.2,.8,.2,1) both; }
.rx-slide-down { animation: rx-slide-down .32s cubic-bezier(.2,.8,.2,1) both; }
.rx-sheet-in { animation: rx-sheet-in .42s cubic-bezier(.2,.8,.2,1) both; }
.rx-shimmer {
  background: linear-gradient(90deg,#F1F2F4 25%,#E6E8EB 37%,#F1F2F4 63%);
  background-size: 400% 100%;
  animation: rx-shimmer 1.6s ease infinite;
}
.dark .rx-shimmer {
  background-image: linear-gradient(90deg,#252932 25%,#3A404B 37%,#252932 63%);
}
@media (prefers-reduced-motion: reduce) {
  .rx-indeterminate, .rx-radar, .rx-slide-up, .rx-slide-down, .rx-shimmer, .rx-sheet-in { animation: none !important; }
}
`;

function getOfferId(offer) {
    return String(offer._id || offer.offerId);
}

export default function PassengerPage() {
    return (
        <AuthGuard role="PASSENGER">
            <PassengerDashboard />
        </AuthGuard>
    );
}

const BD_TERMINAL = ["COMPLETED", "CANCELLED", "DELIVERED", "FAILED"];

function PassengerDashboard() {
    const { user, token } = useAuth();
    const { t } = useLanguage();
    const say = useSay();
    const dialog = useActionDialog();
    // Active non-ride requests (Buy & Deliver + parcels) for the strip
    // on the home panel; the ride itself is already surfaced elsewhere.
    const [activeRequests, setActiveRequests] = useState([]);

    useEffect(() => {
        if (!token) return;
        let cancelled = false;
        (async () => {
            const rows = [];
            try {
                const data = await getMyPurchaseOrders(token);
                const live = (data.orders || []).filter(
                    (order) => !BD_TERMINAL.includes(order.status)
                );
                for (const order of live) {
                    let note = purchaseStatusMeta(order.status).label;
                    if (order.status === "BIDDING") {
                        try {
                            const offersData = await getPurchaseOffers(order._id, token);
                            const count = (offersData.offers || []).filter(
                                (offer) =>
                                    !offer.expiresAt ||
                                    new Date(offer.expiresAt).getTime() > Date.now()
                            ).length;
                            if (count > 0) {
                                note = count === 1 ? t("pHome.offerReceived", { count }) : t("pHome.offersReceived", { count });
                            }
                        } catch { /* Keep the status label. */ }
                    }
                    rows.push({
                        key: `bd:${order._id}`,
                        kind: "BD",
                        title:
                            String(order.itemsText || "").split("\n")[0] ||
                            t("pHome.shoppingRequest"),
                        note,
                        href: `/passenger/buy-deliver/details?id=${order._id}`,
                    });
                }
            } catch { /* Strip simply omits Buy & Deliver on failure. */ }
            try {
                const data = await apiRequest("/parcels/my", { token });
                for (const order of (data.orders || []).filter(isParcelActive)) {
                    rows.push({
                        key: `parcel:${order._id}`,
                        kind: "PARCEL",
                        title: order.destination?.address || t("pHome.parcelDelivery"),
                        note: parcelStatusMeta(order.status).label,
                        href: `/passenger/parcels/details?parcelId=${order._id}`,
                    });
                }
            } catch { /* Strip simply omits parcels on failure. */ }
            if (!cancelled) setActiveRequests(rows.slice(0, 5));
        })();
        return () => { cancelled = true; };
    }, [token]);
    const [notification, setNotification] = useState("");
    const [toast, setToast] = useState(null);
    const [offers, setOffers] = useState([]);
    const [soundEnabled, setSoundEnabled] = useState(false);
    const soundEnabledRef = useRef(false);
    const audioContextRef = useRef(null);
    const lastSoundEventRef = useRef({ key: "", time: 0 });
    const [offerClock, setOfferClock] = useState(Date.now());
    const [waitingSettings, setWaitingSettings] = useState(null);

    useEffect(() => {
        if (!token) return;
        let cancelled = false;

        apiRequest("/rides/waiting-settings", { token })
            .then((data) => {
                if (!cancelled) setWaitingSettings(data);
            })
            .catch(() => {
                if (!cancelled) setWaitingSettings(null);
            });

        return () => { cancelled = true; };
    }, [token]);

    useEffect(() => {
        const timer = setInterval(() => setOfferClock(Date.now()), 1000);
        return () => clearInterval(timer);
    }, []);

    useEffect(() => {
        if (!notification) return;
        setToast({ text: notification, id: Date.now() });
        const timer = setTimeout(() => setToast(null), 4000);
        return () => clearTimeout(timer);
    }, [notification]);

    const playAlert = () => {
        if (!soundEnabledRef.current || typeof window === "undefined") return;
        try {
            const AudioContextClass = window.AudioContext || window.webkitAudioContext;
            if (!AudioContextClass) return;
            const context = audioContextRef.current;
            if (!context || context.state !== "running") return;
            const start = context.currentTime;
            [740, 990].forEach((frequency, index) => {
                const oscillator = context.createOscillator();
                const gain = context.createGain();
                const at = start + index * 0.14;
                oscillator.type = "sine";
                oscillator.frequency.value = frequency;
                gain.gain.setValueAtTime(0.0001, at);
                gain.gain.exponentialRampToValueAtTime(0.09, at + 0.02);
                gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.13);
                oscillator.connect(gain).connect(context.destination);
                oscillator.start(at);
                oscillator.stop(at + 0.14);
            });
        } catch { /* Alerts are optional when audio is unsupported. */ }
    };

    const toggleSound = async () => {
        if (soundEnabledRef.current) {
            soundEnabledRef.current = false;
            setSoundEnabled(false);
            return;
        }
        try {
            const AudioContextClass = window.AudioContext || window.webkitAudioContext;
            if (!AudioContextClass) throw new Error("Audio unsupported on this device");
            const context = audioContextRef.current || new AudioContextClass();
            audioContextRef.current = context;
            await context.resume();
            if (context.state !== "running") throw new Error("Browser blocked sound. Tap again.");
            soundEnabledRef.current = true;
            setSoundEnabled(true);
            setNotification("Ride alert sounds enabled.");
            playAlert(); // audible test from the user's button gesture
        } catch (error) {
            soundEnabledRef.current = false;
            setSoundEnabled(false);
            setNotification(error.message || "Could not enable sound");
        }
    };

    useEffect(() => () => {
        soundEnabledRef.current = false;
        const context = audioContextRef.current;
        audioContextRef.current = null;
        if (context) void context.close().catch(() => { });
    }, []);

    const validOffers = offers.filter((offer) =>
        offer.status !== "REJECTED" &&
        offer.status !== "ACCEPTED" &&
        (!offer.expiresAt || new Date(offer.expiresAt).getTime() > offerClock)
    );

    const [userLocation, setUserLocation] = useState(null);
    const [currentCity, setCurrentCity] = useState("");
    const [focusCities, setFocusCities] = useState([]);
    const [raisingFare, setRaisingFare] = useState(false);
    const [citySupported, setCitySupported] = useState(null);
    useEffect(() => {
        if (!userLocation || !token) return;
        let cancelled = false;
        setCitySupported(null);
        setCurrentCity("");
        async function checkCity() {
            try {
                const params = new URLSearchParams({
                    latitude: String(userLocation.latitude),
                    longitude: String(userLocation.longitude),
                });
                const result = await apiRequest(
                    `/admin/service-areas/check?${params}`,
                    { token }
                );
                if (!cancelled) {
                    setCitySupported(result.supported);
                    setFocusCities(result.focusCities || []);
                    setCurrentCity(result.city || "");
                }
            } catch {
                if (!cancelled) {
                    setCitySupported(null);
                    setCurrentCity("");
                }
            }
        }
        checkCity();
        return () => {
            cancelled = true;
        };
    }, [
        token,
        userLocation?.latitude,
        userLocation?.longitude,
    ]);
    const [pickupAddress, setPickupAddress] = useState("");
    const [fullScreenMap, setFullScreenMap] = useState(false);
    // Map-touch float-out: while the user is touching/dragging the map,
    // hide the header, locate button, home sheet and bottom nav so only
    // the map is visible; everything returns on release.
    const [mapInteracting, setMapInteracting] = useState(false);
    const [mapChatOpen, setMapChatOpen] = useState(false);
    const [bookingOpen, setBookingOpen] = useState(false);
    const [stepState, setStepState] = useState({ step: "where", whereKey: null });
    const [menuOpen, setMenuOpen] = useState(false);
    const [manualPickup, setManualPickup] = useState(false);
    const [mapPickTarget, setMapPickTarget] = useState(null);
    useEffect(() => {
        if (!userLocation || !token || manualPickup) return;
        let cancelled = false;
        async function loadAddress() {
            try {
                const result = await reverseGeocode(
                    userLocation.latitude,
                    userLocation.longitude,
                    token
                );
                if (!cancelled) {
                    // The backend reverse-geocode contract returns the
                    // human-readable label as `name` — including
                    // source:"saved-place" answers like "Near <place>"
                    // (A4). It carries no display_name, so `name` must
                    // win: never drop a returned name for the generic
                    // fallback (and never raw coordinates).
                    setPickupAddress(
                        result?.name ||
                        result?.display_name ||
                        result?.displayName ||
                        result?.address ||
                        "Selected pickup location"
                    );
                }
            } catch {
                if (!cancelled) {
                    setPickupAddress(t("pHome.selectedPickup"));
                }
            }
        }
        loadAddress();
        return () => {
            cancelled = true;
        };
    }, [
        userLocation?.latitude,
        userLocation?.longitude,
        token,
        manualPickup,
    ]);
    const [savedPlaces, setSavedPlaces] = useState([]);
    const [showSavedPlaces, setShowSavedPlaces] = useState(false);
    const [editingPlace, setEditingPlace] = useState(null);
    const [editPlaceName, setEditPlaceName] = useState("");
    const [savingPlace, setSavingPlace] = useState(false);
    const [deletingPlace, setDeletingPlace] = useState(null);
    const [deleteBusy, setDeleteBusy] = useState(false);
    const [destination, setDestination] = useState(null);

    useEffect(() => {
        if (!token) return;
        let cancelled = false;

        apiRequest("/saved-places", { token })
            .then((data) => {
                if (!cancelled) setSavedPlaces(data.places || []);
            })
            .catch(console.error);

        return () => { cancelled = true; };
    }, [token]);
    const [stops, setStops] = useState([]);
    const [destinationQuery, setDestinationQuery] = useState("");
    // Round 5 keyboard handling: which location search (if any) is
    // active in the booking sheet, and the visible viewport above the
    // on-screen keyboard. While a search is active with the keyboard
    // open, the sheet pins itself to the visible region and the
    // destination results take its full remaining height — previously
    // the keyboard overlaid the sheet's lower half and results were
    // squeezed into a one-row strip with nested scrolling.
    const [destinationFocused, setDestinationFocused] = useState(false);
    const [pickupSearchActive, setPickupSearchActive] = useState(false);
    const [stopSearchActive, setStopSearchActive] = useState(false);
    const visibleViewport = useVisibleViewport();
    const handlePickupSearchChange = useCallback((active) => setPickupSearchActive(active), []);
    const handleStopSearchChange = useCallback((active) => setStopSearchActive(active), []);
    const anyBookingSearchActive = bookingOpen && (destinationFocused || pickupSearchActive || stopSearchActive);
    const bookingSheetSearchStyle = anyBookingSearchActive ? visibleViewportSurfaceStyle(visibleViewport) : undefined;
    const [searchResults, setSearchResults] = useState([]);
    const [searching, setSearching] = useState(false);
    const [destinationSelected, setDestinationSelected] = useState(false);
    // Destination search takes over the booking sheet's body while the
    // passenger is picking from results (see the search-state block
    // above); it ends the moment a destination is chosen.
    const destinationSearchMode = Boolean(bookingSheetSearchStyle && destinationFocused && !destinationSelected);
    const [route, setRoute] = useState(null);
    const [routeLoading, setRouteLoading] = useState(false);
    // A step only counts while the where-inputs it was chosen for are still
    // current, so editing pickup/destination/stops returns to the first
    // step. The route object itself is NOT the key: it is rebuilt on
    // trip-type changes and GPS updates, which must not throw the user back
    // to step 1 mid-flow. Coordinates are rounded (~11 m) so GPS jitter
    // does not count as an edit.
    const roundCoord = (point) => point
        ? [Number(point.latitude).toFixed(4), Number(point.longitude).toFixed(4)]
        : null;
    const whereKey = JSON.stringify([
        roundCoord(userLocation),
        roundCoord(destination),
        stops.map((stop) => roundCoord(stop)),
    ]);
    const bookStep = stepState.whereKey === whereKey ? stepState.step : "where";
    const goStep = (step) => setStepState({ step, whereKey });
    const [vehicleType, setVehicleType] = useState("CAR_NON_AC");
    const [tripType, setTripType] = useState("ONE_WAY");
    const [passengerCount, setPassengerCount] = useState(1);
    const [fare, setFare] = useState(null);
    const [fareLoading, setFareLoading] = useState(false);
    const [proposedFare, setProposedFare] = useState("");
    const [booking, setBooking] = useState(false);
    const [cancelling, setCancelling] = useState(false);
    async function cancelRide() {
        if (!activeRide?._id || cancelling) return;
        if (!(await dialog.confirm({
            title: "Cancel this ride?",
            message: "Are you sure you want to cancel this ride?",
            confirmLabel: t("pHome.cancelRide"),
            cancelLabel: t("pHome.keepRide"),
            danger: true,
        }))) return;
        setCancelling(true);
        try {
            await apiRequest(`/rides/${activeRide._id}/cancel`, {
                method: "POST",
                token,
            });
            setActiveRide(null);
            setOffers([]);
            setNotification(t("pHome.notifRideCancelled"));
        } catch (error) {
            setNotification(error.message);
        } finally {
            setCancelling(false);
        }
    }
    const [activeRide, setActiveRide] = useState(null);
    const activeRideRef = useRef(null);
    activeRideRef.current = activeRide;
    const [completedRideId, setCompletedRideId] = useState(null);
    const [completedRide, setCompletedRide] = useState(null);
    const [reviewSubmitted, setReviewSubmitted] = useState(false);
    const activeRideId = activeRide?._id?.toString();

    const waitingStart = activeRide?.status === "DRIVER_ARRIVED"
        ? (activeRide.pickupWaitingSince || activeRide.driverArrivedAt)
        : activeRide?.status === "TRIP_STARTED"
            ? activeRide.stopWaitingSince
            : null;

    const waitingSeconds = waitingStart
        ? Math.max(0, Math.floor(
            (offerClock - new Date(waitingStart).getTime()) / 1000
        ))
        : 0;

    const freeWaitingMinutes = Number(waitingSettings?.freeWaitingMinutes ?? 5);
    const waitingRate = Number(waitingSettings?.waitingChargePerMinute ?? 0);
    const overtimeMinutes = Math.max(
        0,
        Math.ceil(waitingSeconds / 60) - freeWaitingMinutes
    );
    const liveWaitingCharge = calculateWaitingCharge(
        waitingSeconds,
        freeWaitingMinutes,
        waitingRate
    );

    const waitingAlertRef = useRef("");

    useEffect(() => {
        if (!activeRide?._id || !waitingStart || !waitingSettings) return;

        const alertKey = `${activeRide._id}:${waitingStart}`;

        if (
            waitingRate > 0 &&
            overtimeMinutes > 0 &&
            waitingAlertRef.current !== alertKey
        ) {
            waitingAlertRef.current = alertKey;
            setNotification(
                `Waiting overtime started! Your driver is waiting. Rs. ${waitingRate}/minute extra charges apply.`
            );
            playAlert();
        }
    }, [activeRide?._id, waitingStart, waitingSettings, overtimeMinutes, waitingRate]);
    const { driverLocation, driverLocationUpdatedAt, driverLocationFresh } = useLiveDriverLocation(activeRideId, token, Boolean(activeRide?.driverId || ASSIGNED_STATUSES.includes(activeRide?.status)));
    const searchingForDriver = Boolean(activeRide && SEARCHING_STATUSES.includes(activeRide.status));
    const rideAssigned = Boolean(activeRide && ASSIGNED_STATUSES.includes(activeRide.status));

    useEffect(() => {
        if (searchingForDriver && validOffers.length > 0) {
            setFullScreenMap(false);
            setBookingOpen(false);
            setMapChatOpen(false);
        }
    }, [searchingForDriver, validOffers.length]);
    const { unread: unreadMessages, markRead: markMessagesRead } = useRideUnreadMessages(
        rideAssigned ? activeRideId : null, token, user?._id || user?.id, mapChatOpen
    );
    useEffect(() => {
        if (rideAssigned) setFullScreenMap(true);
    }, [activeRide?._id, rideAssigned]);
    useEffect(() => {
        if (!rideAssigned) setMapChatOpen(false);
    }, [rideAssigned]);
    const nearbyDrivers = useNearbyDrivers(activeRideId, token, searchingForDriver, userLocation);
    const [liveRoute, setLiveRoute] = useState(null);
    useEffect(() => {
        setLiveRoute(null);
    }, [activeRideId, activeRide?.status, activeRide?.stopsCompleted]);
    const [rideRestoring, setRideRestoring] = useState(true);
    useEffect(() => {
        if (!token) return;
        let disposed = false;
        let requestId = 0;
        async function syncRide() {
            const currentRequest = ++requestId;
            try {
                const [activeResult, completedResult] = await Promise.all([
                    apiRequest("/rides/active", { token }),
                    apiRequest("/rides/latest-completed", { token }),
                ]);
                if (disposed || currentRequest !== requestId) return;
                setActiveRide(activeResult.ride || null);
                const completed = completedResult.ride;
                if (completed && !completedResult.reviewed) {
                    setCompletedRideId(String(completed._id));
                    setCompletedRide(completed);
                    setReviewSubmitted(false);
                } else {
                    setCompletedRideId(null);
                    setReviewSubmitted(Boolean(completedResult.reviewed));
                }
            } catch (error) {
                if (!disposed) {
                    console.error("Ride synchronization failed:", error.message);
                }
            }
        }
        function onForeground() {
            if (document.visibilityState === "visible") {
                syncRide();
            }
        }
        function onFocus() {
            syncRide();
        }
        function onOnline() {
            syncRide();
        }
        const socket = getRealtimeSocket();
        document.addEventListener("visibilitychange", onForeground);
        window.addEventListener("focus", onFocus);
        window.addEventListener("online", onOnline);
        socket?.on("connect", syncRide);

        const refreshTimer = setInterval(() => {
            if (document.visibilityState === "visible") {
                syncRide();
            }
        }, 5000);

        return () => {
            clearInterval(refreshTimer);
            disposed = true;
            requestId++;
            document.removeEventListener("visibilitychange", onForeground);
            window.removeEventListener("focus", onFocus);
            window.removeEventListener("online", onOnline);
            socket?.off("connect", syncRide);
        };
    }, [token]);
    useEffect(() => {
        if (!token) return;
        let cancelled = false;
        async function restoreRide() {
            try {
                const [activeResult, completedResult] = await Promise.all([
                    apiRequest("/rides/active", { token }),
                    apiRequest("/rides/latest-completed", { token }),
                ]);
                if (!cancelled) {
                    setActiveRide(activeResult.ride || null);
                    const completed = completedResult.ride;
                    if (completed && !completedResult.reviewed) {
                        setCompletedRideId(String(completed._id));
                        setCompletedRide(completed);
                        setReviewSubmitted(false);
                    } else {
                        setCompletedRideId(null);
                        setReviewSubmitted(Boolean(completedResult.reviewed));
                    }
                }
            } catch (error) {
                if (!cancelled) setNotification(error.message);
            } finally {
                if (!cancelled) setRideRestoring(false);
            }
        }
        restoreRide();
        return () => {
            cancelled = true;
        };
    }, [token]);
    const [selectingOfferId, setSelectingOfferId] = useState(null);
    useEffect(() => {
        const rideId = String(activeRide?._id || "");
        if (!rideId || !token || !SEARCHING_STATUSES.includes(activeRide.status)) {
            setOffers([]);
            return;
        }

        let disposed = false;
        let sequence = 0;
        const socket = getRealtimeSocket();

        async function syncOffers() {
            const current = ++sequence;
            try {
                const data = await apiRequest(`/rides/${rideId}/offers`, { token });
                if (!disposed && current === sequence) {
                    setOffers((data.offers || []).map((offer) => ({
                        ...offer,
                        offerId: String(offer._id || offer.offerId),
                    })));
                }
            } catch (error) {
                if (!disposed && current === sequence) setNotification(error.message);
            }
        }

        const onForeground = () => {
            if (document.visibilityState === "visible") void syncOffers();
        };
        void syncOffers();
        const interval = window.setInterval(() => {
            if (document.visibilityState === "visible") void syncOffers();
        }, 15000);
        socket?.on("connect", syncOffers);
        document.addEventListener("visibilitychange", onForeground);
        return () => {
            disposed = true;
            sequence++;
            window.clearInterval(interval);
            socket?.off("connect", syncOffers);
            document.removeEventListener("visibilitychange", onForeground);
        };
    }, [activeRide?._id, activeRide?.status, token]);

    async function rejectOffer(offerId) {
        if (!activeRide?._id || selectingOfferId) return;
        setSelectingOfferId(offerId);
        try {
            await apiRequest(
                `/rides/${activeRide._id}/offers/${offerId}/reject`,
                {
                    method: "PATCH",
                    token,
                }
            );
            setOffers((previous) =>
                previous.filter(
                    (offer) =>
                        String(offer._id || offer.offerId) !== String(offerId)
                )
            );
            setNotification(t("pHome.notifOfferRejected"));
        } catch (error) {
            setNotification(error.message);
        } finally {
            setSelectingOfferId(null);
        }
    }
    async function acceptOffer(offerId) {
        if (!activeRide?._id || selectingOfferId) return;
        setSelectingOfferId(offerId);
        try {
            await apiRequest(`/rides/${activeRide._id}/select-driver`, {
                method: "POST",
                token,
                body: JSON.stringify({ offerId }),
            });
            setActiveRide((previous) => ({
                ...previous,
                status: "DRIVER_SELECTED",
            }));
            setOffers([]);
            setMapChatOpen(false);
            setFullScreenMap(true);
            setNotification("Driver selected successfully!");
        } catch (error) {
            setNotification(error.message);
        } finally {
            setSelectingOfferId(null);
        }
    }
    // Raise the offer on the ride that is already searching. The server
    // tells the drivers again; nothing is cancelled.
    async function raiseRideFare(requestedPrice) {
        const rideId = activeRide?._id;
        if (!rideId || raisingFare) return;
        setRaisingFare(true);
        try {
            const data = await apiRequest(`/rides/${rideId}/fare`, {
                method: "PATCH",
                token,
                body: JSON.stringify({ requestedPrice }),
            });
            setActiveRide((previous) =>
                previous && String(previous._id) === String(rideId)
                    ? { ...previous, ...data.ride }
                    : previous
            );
        } catch (error) {
            setNotification(error.message);
        } finally {
            setRaisingFare(false);
        }
    }
    async function bookRide() {
        const price = Number(proposedFare);
        if (!userLocation || !destination || !route || !fare ||
            !Number.isSafeInteger(price) || price <= 0 || booking) {
            setNotification("Please select a valid ride and fare.");
            return;
        }
        setBooking(true);
        try {
            const data = await apiRequest("/rides", {
                method: "POST",
                token,
                body: JSON.stringify({
                    pickup: userLocation,
                    destination: {
                        latitude: destination.latitude,
                        longitude: destination.longitude,
                    },
                    vehicleType,
                    tripType,
                    requestedPrice: price,
                    passengerCount,
                    stops: stops.map(({ latitude, longitude, name }) => ({
                        latitude,
                        longitude,
                        name,
                    })),
                }),
            });
            setOffers([]);
            setActiveRide(data.ride);
            setBookingOpen(false);
            setFullScreenMap(true);
            setNotification(t("pHome.notifRideRequested"));
        } catch (error) {
            setNotification(error.message);
        } finally {
            setBooking(false);
        }
    }
    useEffect(() => {
        if (!route?.distanceKm || !token) {
            setFare(null);
            return;
        }
        let cancelled = false;
        setFare(null);
        setFareLoading(true);
        getSuggestedFare(vehicleType, route.distanceKm, token)
            .then((result) => {
                if (!cancelled) {
                    setFare(result);
                    setProposedFare(String(result.suggestedFare));
                }
            })
            .catch((error) => {
                if (!cancelled) setNotification(error.message);
            })
            .finally(() => {
                if (!cancelled) setFareLoading(false);
            });
        return () => {
            cancelled = true;
        };
    }, [vehicleType, route?.distanceKm, token, tripType]);
    useEffect(() => {
        const seats = getVehicle(vehicleType)?.seats || 1;
        setPassengerCount((count) => Math.min(Math.max(1, count), seats));
    }, [vehicleType]);
    useEffect(() => {
        if (
            !token ||
            !userLocation ||
            destinationSelected ||
            destinationQuery.trim().length < 3
        ) {
            setSearchResults([]);
            setSearching(false);
            return;
        }
        let cancelled = false;
        setSearching(true);
        const timer = setTimeout(async () => {
            try {
                const results = await searchLocations(
                    destinationQuery,
                    token,
                    userLocation
                );
                if (!cancelled) setSearchResults(results);
            } catch (error) {
                if (!cancelled) {
                    setSearchResults([]);
                    setNotification(error.message);
                }
            } finally {
                if (!cancelled) setSearching(false);
            }
        }, 500);
        return () => {
            cancelled = true;
            clearTimeout(timer);
        };
    }, [
        destinationQuery,
        token,
        userLocation?.latitude,
        userLocation?.longitude,
    ]);
    const [locating, setLocating] = useState(false);
    const [mapLocateRequest, setMapLocateRequest] = useState(0);
    const locationRequested = useRef(false);
    useEffect(() => {
        if (locationRequested.current) return;
        locationRequested.current = true;
        locateMe();
    }, []);
    async function locateMe() {
        setLocating(true);
        try {
            const position = await Geolocation.getCurrentPosition({
                enableHighAccuracy: true,
                timeout: 15000,
            });
            setManualPickup(false);
            setUserLocation({
                latitude: position.coords.latitude,
                longitude: position.coords.longitude,
            });
            setMapLocateRequest((n) => n + 1);
        } catch (error) {
            console.error("GPS Error:", error);
            setNotification(error.message || "Unable to detect location.");
        } finally {
            setLocating(false);
        }
    }
    useEffect(() => {
        const socket = getRealtimeSocket();
        if (!socket) return;
        const handleOffer = (data) => {
            if (String(data.rideId) !== String(activeRideId)) return;
            const eventKey = `${data.offerId || data._id}:${data.price}:${data.expiresAt}`;
            if (lastSoundEventRef.current.key !== eventKey ||
                Date.now() - lastSoundEventRef.current.time > 2500) {
                lastSoundEventRef.current = { key: eventKey, time: Date.now() };
                playAlert();
            }
            setOffers((previous) => {
                const id = String(data.offerId || data._id);
                return [
                    {
                        ...data,
                        _id: id,
                        offerId: id,
                    },
                    ...previous.filter(
                        (offer) =>
                            String(offer._id || offer.offerId) !== id
                    ),
                ];
            });
            setNotification("New driver offer received!");
        };
        const handleRide = () => {
            setNotification(t("pHome.notifRequestActive"));
        };
        const handleCompleted = (data) => {
            if (String(data.rideId) !== String(activeRideId)) return;
            playAlert();
            const finishedRide = activeRideRef.current;
            if (finishedRide && String(finishedRide._id) === String(data.rideId)) {
                setCompletedRide({ ...finishedRide, status: "TRIP_COMPLETED" });
            }
            setCompletedRideId(String(data.rideId));
            setReviewSubmitted(false);
            setActiveRide((previous) => {
                if (String(previous?._id) !== String(data.rideId)) {
                    return previous;
                }
                return null;
            });
            setOffers([]);
            setNotification("Trip completed! Please rate your driver.");
        };
        const handleTripStatus = (data) => {
            if (String(data.rideId) !== String(activeRideId)) return;
            setActiveRide((previous) => {
                if (!previous || String(previous._id) !== String(data.rideId)) {
                    return previous;
                }
                return {
                    ...previous,
                    status: data.status,
                    ...(data.pickupWaitingSince !== undefined
                        ? { pickupWaitingSince: data.pickupWaitingSince }
                        : {}),
                    ...(data.driverArrivedAt !== undefined
                        ? { driverArrivedAt: data.driverArrivedAt }
                        : {}),
                    ...(data.stopWaitingSince !== undefined
                        ? { stopWaitingSince: data.stopWaitingSince }
                        : {}),
                };
            });
            const messages = {
                DRIVER_EN_ROUTE: t("pHome.notifDriverEnRoute"),
                DRIVER_ARRIVED: t("pHome.notifDriverArrived"),
                TRIP_STARTED: t("pHome.notifTripStarted"),
            };
            if (messages[data.status]) {
                setNotification(messages[data.status]);
                if (data.status === "DRIVER_ARRIVED") playAlert();
            }
        };
        const handleStopWaiting = (data) => {
            if (String(data.rideId) !== String(activeRideId)) return;

            setActiveRide((previous) => previous ? {
                ...previous,
                stopWaitingSince: data.stopWaitingSince,
                stopsCompleted: data.stopsCompleted,
                waitingCharge: data.waitingCharge ?? previous.waitingCharge,
            } : previous);
        };

        socket.on("ride:stop:updated", handleStopWaiting);
        socket.on("ride:status:updated", handleTripStatus);
        socket.on("ride:started", handleTripStatus);
        socket.on("ride:completed", handleCompleted);
        socket.on("ride:offer:new", handleOffer);
        socket.on("ride:offer:updated", handleOffer);
        socket.on("ride:created", handleRide);
        return () => {
            socket.off("ride:stop:updated", handleStopWaiting);
            socket.off("ride:status:updated", handleTripStatus);
            socket.off("ride:started", handleTripStatus);
            socket.off("ride:completed", handleCompleted);
            socket.off("ride:offer:new", handleOffer);
            socket.off("ride:offer:updated", handleOffer);
            socket.off("ride:created", handleRide);
        };
    }, [activeRideId]);
    useEffect(() => {
        if (!userLocation || !destination || !token) {
            setRoute(null);
            return;
        }
        let cancelled = false;
        async function loadRoute() {
            setRouteLoading(true);
            setRoute(null);
            try {
                const waypoints = [
                    userLocation,
                    ...stops,
                    destination,
                    ...(tripType === "ROUND_TRIP" ? [userLocation] : []),
                ];
                const legs = await Promise.all(
                    waypoints.slice(0, -1).map((point, index) =>
                        calculateRoute(
                            {
                                latitude: point.latitude,
                                longitude: point.longitude,
                            },
                            {
                                latitude: waypoints[index + 1].latitude,
                                longitude: waypoints[index + 1].longitude,
                            },
                            token
                        )
                    )
                );
                const result = {
                    distanceKm: Number(
                        legs.reduce(
                            (sum, leg) => sum + Number(leg.distanceKm), 0
                        ).toFixed(2)
                    ),
                    durationMinutes: Math.ceil(
                        legs.reduce(
                            (sum, leg) => sum + Number(leg.durationMinutes), 0
                        )
                    ),
                };
                if (
                    !Number.isFinite(result.distanceKm) ||
                    !Number.isFinite(result.durationMinutes) ||
                    result.distanceKm <= 0
                ) {
                    throw new Error("Unable to calculate complete journey");
                }
                if (!cancelled) setRoute(result);
            } catch (error) {
                if (!cancelled) setNotification(error.message);
            } finally {
                if (!cancelled) setRouteLoading(false);
            }
        }
        loadRoute();
        return () => {
            cancelled = true;
        };
    }, [
        userLocation?.latitude,
        userLocation?.longitude,
        destination?.latitude,
        destination?.longitude,
        JSON.stringify(stops.map(
            ({ latitude, longitude }) => [latitude, longitude]
        )),
        token,
        tripType,
    ]);

    async function handleMapPick(position) {
        const target = mapPickTarget;
        setMapPickTarget(null);
        setFullScreenMap(false);
        setBookingOpen(true);
        let name = target === "pickup" ? t("pHome.pinnedPickup") : t("pHome.pinnedDestination");
        try {
            const result = await reverseGeocode(position.latitude, position.longitude, token);
            // Same A4 contract as the current-location label above:
            // the backend returns the name as `name` (e.g. the
            // saved-place fallback "Near <place>") — display it as-is.
            name = result?.name || result?.display_name || result?.displayName || result?.address || name;
        } catch { /* Keep the pinned label when the address lookup fails. */ }
        if (target === "pickup") {
            setManualPickup(true);
            setPickupAddress(name);
            setUserLocation({ latitude: position.latitude, longitude: position.longitude });
            setRoute(null);
            setFare(null);
            setNotification(t("pHome.pickupSetOnMap"));
        } else {
            setDestination({ latitude: position.latitude, longitude: position.longitude, name, display_name: name });
            setDestinationSelected(true);
            setDestinationQuery(name);
            setSearchResults([]);
        }
    }

    function startMapPick(target) {
        setMapPickTarget(target);
        setBookingOpen(false);
        setFullScreenMap(true);
    }

    function finishCompletedTrip({ rated }) {
        setReviewSubmitted(true);
        setCompletedRideId(null);
        setCompletedRide(null);
        setDestination(null);
        setDestinationQuery("");
        setDestinationSelected(false);
        setStops([]);
        setRoute(null);
        setFare(null);
        setProposedFare("");
        setFullScreenMap(false);
        setBookingOpen(false);
        if (rated) setNotification("Thank you for rating your driver!");
    }

    const fareValue = Number(proposedFare);
    const fareIsValid = Number.isSafeInteger(fareValue) && fareValue > 0;
    const adjustFare = (delta) => {
        const base = Number.isFinite(fareValue) && fareValue > 0 ? fareValue : Number(fare?.suggestedFare || 0);
        setProposedFare(String(Math.max(FARE_STEP, Math.round(base + delta))));
    };
    const fareDelta = fare && fareIsValid ? fareValue - Number(fare.suggestedFare) : 0;
    const canBook = !(booking || rideRestoring || !route || !fare || fareLoading || routeLoading || !!activeRide || !fareIsValid);
    const onlineNearby = Number(nearbyDrivers?.onlineDrivers || 0);
    const selectedVehicle = getVehicle(vehicleType) || VEHICLES[2];
    const bookingHint = !destination
        ? t("pHome.hintDestination")
        : routeLoading ? t("pHome.hintRoute")
            : fareLoading ? t("pHome.hintFare")
                : !fareIsValid && fare ? t("pHome.hintValidFare") : "";
    const sheetRatio = mapPickTarget || (!activeRide && !bookingOpen) || fullScreenMap
        ? 0.12
        : !activeRide ? 0.12 : searchingForDriver ? 0.58 : 0.46;
    useEffect(() => { if (activeRide) setBookingOpen(false); }, [activeRide?._id]);
    const pickupLabel = activeRide ? placeLabel(activeRide.pickup, pickupAddress || t("pHome.pickupLocation")) : pickupAddress;
    const destinationLabel = activeRide
        ? placeLabel(
            activeRide.tripType === "ROUND_TRIP"
                ? activeRide.stops?.[activeRide.stops.length - 1] || activeRide.destination
                : activeRide.destination,
            destinationQuery || "Destination"
        )
        : destinationQuery;

    return (
        <main className="relative h-dvh w-full overflow-hidden bg-pd-bg text-pd-text">
            <style>{MOTION_STYLES}</style>

            {deletingPlace && (
                <div className="fixed inset-0 z-[110] flex items-center justify-center bg-pd-scrim px-5 backdrop-blur-sm">
                    <div
                        role="alertdialog"
                        aria-modal="true"
                        aria-labelledby="delete-place-title"
                        aria-describedby="delete-place-description"
                        className="w-full max-w-sm rounded-[28px] border border-pd-line bg-pd-surface p-6 text-pd-text shadow-2xl"
                    >
                        <div className="mb-5 flex h-14 w-14 items-center justify-center rounded-2xl bg-red-500/10">
                            <Trash2 size={26} className="text-pd-danger" />
                        </div>

                        <h2 id="delete-place-title" className="text-xl font-extrabold">
                            Remove saved place?
                        </h2>

                        <p id="delete-place-description" className="mt-2 text-sm leading-6 text-pd-muted">
                            Are you sure you want to remove{" "}
                            <span className="font-bold text-pd-text">
                                {deletingPlace.name}
                            </span>
                            ? You can save it again later.
                        </p>

                        <div className="mt-7 flex gap-3">
                            <button
                                type="button"
                                disabled={deleteBusy}
                                onClick={() => setDeletingPlace(null)}
                                className="flex-1 rounded-xl bg-pd-surface-2 py-3.5 text-sm font-bold text-pd-text disabled:opacity-50"
                            >
                                Cancel
                            </button>

                            <button
                                type="button"
                                disabled={deleteBusy}
                                onClick={async () => {
                                    if (deleteBusy) return;
                                    setDeleteBusy(true);

                                    try {
                                        await apiRequest(
                                            `/saved-places/${deletingPlace._id}`,
                                            {
                                                method: "DELETE",
                                                token,
                                            }
                                        );

                                        setSavedPlaces((previous) =>
                                            previous.filter(
                                                (item) => item._id !== deletingPlace._id
                                            )
                                        );

                                        setDeletingPlace(null);
                                        setNotification("Saved place removed.");
                                    } catch (error) {
                                        setNotification(error.message);
                                    } finally {
                                        setDeleteBusy(false);
                                    }
                                }}
                                className="flex-1 rounded-xl bg-red-500 py-3.5 text-sm font-extrabold text-white transition-colors hover:bg-red-600 disabled:opacity-50"
                            >
                                {deleteBusy ? "Removing..." : "Remove"}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {editingPlace && (
                <div className="fixed inset-0 z-[100] flex items-center justify-center bg-pd-scrim px-5 backdrop-blur-sm">
                    <form
                        onSubmit={async (e) => {
                            e.preventDefault();

                            const name = editPlaceName.trim();
                            if (!name || savingPlace) return;

                            if (name === editingPlace.name) {
                                setEditingPlace(null);
                                return;
                            }

                            setSavingPlace(true);

                            try {
                                const result = await apiRequest(
                                    `/saved-places/${editingPlace._id}`,
                                    {
                                        method: "PATCH",
                                        token,
                                        body: JSON.stringify({ name }),
                                    }
                                );

                                setSavedPlaces((previous) =>
                                    previous.map((place) =>
                                        place._id === editingPlace._id
                                            ? result.place
                                            : place
                                    )
                                );

                                setEditingPlace(null);
                                setNotification("Location updated successfully.");
                            } catch (error) {
                                setNotification(error.message);
                            } finally {
                                setSavingPlace(false);
                            }
                        }}
                        className="w-full max-w-sm rounded-[28px] border border-pd-line bg-pd-surface p-5 text-pd-text shadow-2xl"
                    >
                        <div className="mb-5 flex items-center justify-between">
                            <div>
                                <h2 className="text-xl font-extrabold">
                                    Edit Location
                                </h2>
                                <p className="mt-1 text-xs text-pd-faint">
                                    Update your saved place name
                                </p>
                            </div>

                            <button
                                type="button"
                                onClick={() => setEditingPlace(null)}
                                disabled={savingPlace}
                                className="flex h-9 w-9 items-center justify-center rounded-full bg-pd-surface-2 text-xl text-pd-text"
                            >
                                ×
                            </button>
                        </div>

                        <label className="mb-2 block text-xs font-semibold text-pd-muted">
                            LOCATION NAME
                        </label>

                        <input
                            autoFocus
                            type="text"
                            maxLength={100}
                            required
                            value={editPlaceName}
                            onChange={(e) => setEditPlaceName(e.target.value)}
                            placeholder="Enter location name"
                            className="h-13 w-full rounded-xl border border-pd-line-strong bg-pd-surface-2 px-4 py-3 text-sm font-semibold text-pd-text outline-none transition-colors focus:border-[#087F5B]"
                        />

                        <div className="mt-6 flex gap-3">
                            <button
                                type="button"
                                disabled={savingPlace}
                                onClick={() => setEditingPlace(null)}
                                className="flex-1 rounded-xl bg-pd-surface-2 py-3.5 text-sm font-bold text-pd-text"
                            >
                                Cancel
                            </button>

                            <button
                                type="submit"
                                disabled={savingPlace || !editPlaceName.trim()}
                                className="flex-1 rounded-xl bg-[#087F5B] py-3.5 text-sm font-extrabold text-white disabled:opacity-50"
                            >
                                {savingPlace ? "Saving..." : "Save Changes"}
                            </button>
                        </div>
                    </form>
                </div>
            )}
            <div
                className="absolute inset-0"
                onPointerDown={() => setMapInteracting(true)}
                onPointerUp={() => setMapInteracting(false)}
                onPointerCancel={() => setMapInteracting(false)}
                onPointerLeave={() => setMapInteracting(false)}
            >
                <RideMap
                    userLocation={activeRide?.pickup || userLocation}
                    locateRequest={mapLocateRequest}
                    driverLocation={driverLocation}
                    nearbyDriverCells={nearbyDrivers?.cells || []}
                    navigationMode={rideAssigned}
                    followDriver={Boolean(driverLocation && activeRide?.status === "DRIVER_EN_ROUTE")}
                    destination={activeRide
                        ? (["DRIVER_SELECTED", "DRIVER_EN_ROUTE"].includes(activeRide.status) ? activeRide.pickup : activeRide.destination)
                        : destination}
                    stops={activeRide
                        ? (activeRide.status === "TRIP_STARTED"
                            ? (activeRide.stops || []).slice(activeRide.stopsCompleted || 0)
                            : [])
                        : [
                            ...stops,
                            ...(tripType === "ROUND_TRIP" && destination ? [destination] : []),
                        ]}
                    onPickupChange={!activeRide && !mapPickTarget ? (position) => {
                        setManualPickup(false);
                        setUserLocation(position);
                        setNotification("Pickup updated on the map.");
                    } : null}
                    onRouteUpdate={rideAssigned ? setLiveRoute : null}
                    onMapClick={mapPickTarget ? handleMapPick : null}
                    onPlaceSelect={activeRide ? null : async (place) => {
                        if (place.mode === "save") {
                            try {
                                const result = await apiRequest("/saved-places", {
                                    method: "POST",
                                    token,
                                    body: JSON.stringify({
                                        type: place.type,
                                        name: place.name,
                                        address: place.name,
                                        latitude: place.latitude,
                                        longitude: place.longitude,
                                    }),
                                });

                                setSavedPlaces((previous) => [
                                    ...previous.filter((p) =>
                                        p._id !== result.place._id &&
                                        !(place.type !== "FAVORITE" && p.type === place.type)
                                    ),
                                    result.place,
                                ]);

                                setNotification("Location saved successfully.");
                            } catch (error) {
                                setNotification(error.message);
                            }
                            return;
                        }

                        const point = {
                            latitude: place.latitude,
                            longitude: place.longitude,
                            name: place.name,
                            display_name: place.name,
                        };

                        setMapPickTarget(null);
                        setFullScreenMap(false);
                        setBookingOpen(true);

                        if (place.mode === "pickup") {
                            setManualPickup(true);
                            setUserLocation(point);
                            setPickupAddress(place.name);
                            setRoute(null);
                            setFare(null);
                        } else {
                            setDestination(point);
                            setDestinationQuery(place.name);
                            setDestinationSelected(true);
                            setSearchResults([]);
                            setRoute(null);
                            setFare(null);
                        }
                    }}
                    passengerView
                    searching={searchingForDriver}
                    vehicleType={activeRide?.vehicleType || vehicleType}
                    vehicleColor={activeRide?.driverId?.vehicle?.color || activeRide?.driverId?.vehicleColor || null}
                    sheetRatio={sheetRatio}
                    showNavigationControl={false}
                />
            </div>

            {!mapInteracting && (
            <header className="pointer-events-none absolute inset-x-0 top-0 z-30 flex items-center justify-between gap-3 px-4 pb-4 pt-[max(16px,env(safe-area-inset-top))]">
                <div className="pointer-events-auto relative">
                    <button type="button" aria-label="Open menu" aria-expanded={menuOpen}
                        onClick={() => setMenuOpen((open) => !open)}
                        className={`flex h-12 w-12 items-center justify-center rounded-2xl bg-pd-surface text-pd-text transition-transform active:scale-95 ${FLOATING_SHADOW}`}>
                        {menuOpen ? <X size={23} /> : <Menu size={23} />}
                    </button>
                </div>

                {/* Only good news here: "0 online" made people leave
                    before asking, although drivers are called in. */}
                {onlineNearby > 0 && (
                    <div className={`pointer-events-auto flex min-w-0 items-center gap-2 rounded-full bg-pd-surface px-3.5 py-2.5 text-xs font-bold text-pd-text ${FLOATING_SHADOW}`}>
                        <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-[#087F5B]" />
                        <span className="truncate">{onlineNearby} {say("drivers nearby", "ڈرائیور قریب ہیں")}</span>
                    </div>
                )}

                <Link href="/passenger/complaints" aria-label="Help"
                    className={`pointer-events-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-pd-surface text-pd-text transition-transform active:scale-95 ${FLOATING_SHADOW}`}>
                    <CircleHelp size={22} />
                </Link>
            </header>
            )}

            {menuOpen && (
                <>
                    <button type="button" aria-label="Close menu" onClick={() => setMenuOpen(false)}
                        className="absolute inset-0 z-30 bg-black/20" />
                    <nav aria-label="Passenger menu"
                        className={`absolute left-4 top-[calc(max(16px,env(safe-area-inset-top))+60px)] z-40 w-64 max-w-[calc(100vw-32px)] space-y-1 rounded-2xl bg-pd-surface p-2 text-pd-text ${FLOATING_SHADOW}`}>
                        <Link href="/passenger/account" onClick={() => setMenuOpen(false)}
                            className="flex min-h-12 items-center gap-3 rounded-xl px-3 text-sm font-semibold hover:bg-pd-surface-2">
                            <UserRound size={19} /> My account
                        </Link>
                        <button type="button" onClick={toggleSound}
                            className="flex min-h-12 w-full items-center gap-3 rounded-xl px-3 text-left text-sm font-semibold hover:bg-pd-surface-2">
                            {soundEnabled ? <Volume2 size={19} /> : <VolumeX size={19} />}
                            {soundEnabled ? "Mute alerts" : "Enable sound"}
                        </button>
                        <button type="button" onClick={() => {
                            setNotification((message) => message || "No new notifications");
                            setMenuOpen(false);
                        }} className="flex min-h-12 w-full items-center gap-3 rounded-xl px-3 text-left text-sm font-semibold hover:bg-pd-surface-2">
                            <Bell size={19} /> Notifications
                            {notification && <span className="ml-auto h-2 w-2 rounded-full bg-pd-danger" />}
                        </button>
                    </nav>
                </>
            )}

            {!activeRide && !mapInteracting && mapPickTarget && (
                <div className="absolute right-4 bottom-[calc(250px+env(safe-area-inset-bottom))] z-20">
                    <LocateButton onClick={locateMe} locating={locating} />
                </div>
            )}

            {toast && !mapPickTarget && (
                <div
                    key={toast.id}
                    role="status"
                    aria-live="polite"
                    className="rx-slide-down pointer-events-none absolute left-4 right-[76px] top-[calc(max(16px,env(safe-area-inset-top))+64px)] z-40 mx-auto max-w-md rounded-2xl bg-pd-ink px-4 py-3 text-sm font-semibold text-pd-ink-text shadow-xl"
                >
                    {toast.text}
                </div>
            )}

            {mapPickTarget && (
                <MapPickBanner target={mapPickTarget} onCancel={() => { setMapPickTarget(null); setFullScreenMap(false); }} />
            )}

            {!activeRide && !mapPickTarget && !bookingOpen && !mapInteracting && (
                <div className="absolute inset-x-0 bottom-[calc(68px+env(safe-area-inset-bottom))] z-20 rounded-t-[28px] border-t border-pd-line bg-pd-surface px-4 pb-4 pt-3 shadow-[0_-12px_36px_rgba(17,17,17,0.16)]">
                    <div className="absolute -top-[68px] right-4">
                        <LocateButton onClick={locateMe} locating={locating} />
                    </div>
                    <div className="mx-auto max-w-lg space-y-3">
                        <span className="mx-auto block h-1.5 w-10 rounded-full bg-pd-surface-3" aria-hidden="true" />
                        <button type="button" onClick={() => setBookingOpen(true)}
                            className="flex h-16 w-full items-center gap-3 rounded-2xl bg-pd-accent px-5 text-left text-pd-accent-ink shadow-[0_8px_24px_rgba(8,127,91,0.35)] transition-transform active:scale-[0.98]"
                            aria-label={t("ride.whereToHowMuchAria")}>
                            <Crosshair size={24} className="shrink-0" aria-hidden="true" />
                            <span className="min-w-0 flex-1 truncate text-lg font-extrabold">{t("ride.whereToHowMuch")}</span>
                            <ArrowRight size={22} className="shrink-0" aria-hidden="true" />
                        </button>
                        {savedPlaces.length > 0 && (
                            <ul aria-label="Saved places" className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                                {savedPlaces.map((place) => (
                                    <li key={place._id} className="shrink-0">
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setDestination({
                                                    latitude: place.latitude,
                                                    longitude: place.longitude,
                                                    name: place.name,
                                                    display_name: place.name,
                                                });
                                                setDestinationQuery(place.name);
                                                setDestinationSelected(true);
                                                setSearchResults([]);
                                                setRoute(null);
                                                setFare(null);
                                                setBookingOpen(true);
                                            }}
                                            className="flex h-11 max-w-[220px] items-center gap-2 rounded-full border border-pd-line bg-pd-surface-2 pl-2.5 pr-4 text-sm font-bold text-pd-text transition-transform active:scale-95"
                                        >
                                            <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-pd-accent-soft text-pd-accent-text" aria-hidden="true">
                                                {place.type === "HOME" ? <House size={15} /> : place.type === "WORK" ? <Briefcase size={15} /> : <Star size={15} />}
                                            </span>
                                            <span className="truncate">{place.name}</span>
                                        </button>
                                    </li>
                                ))}
                            </ul>
                        )}
                        {destinationSelected && destinationQuery && <p className="truncate px-1 text-xs text-pd-muted">Last selected: {destinationQuery}</p>}
                        {activeRequests.length > 0 && (
                            <section aria-label={t("pHome.activeRequests")} className="space-y-2">
                                <h2 className="px-1 text-xs font-extrabold uppercase tracking-wider text-pd-muted">
                                    {t("pHome.activeRequests")}
                                </h2>
                                {activeRequests.map((row) => (
                                    <Link
                                        key={row.key}
                                        href={row.href}
                                        className="flex min-h-14 items-center gap-3 rounded-2xl border border-pd-line bg-pd-surface-2 px-3 py-2.5 text-pd-text transition-transform active:scale-[0.99]"
                                    >
                                        <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${row.kind === "BD" ? "bg-pd-accent-soft text-pd-accent-text" : "bg-pd-info-soft text-pd-info"}`}>
                                            {row.kind === "BD" ? <ShoppingBag size={19} /> : <Package size={19} />}
                                        </span>
                                        <span className="min-w-0 flex-1">
                                            <span className="block truncate text-sm font-bold">{row.title}</span>
                                            <span className="block truncate text-xs text-pd-muted">{row.note}</span>
                                        </span>
                                        <ChevronRight size={18} className="shrink-0 text-pd-faint" />
                                    </Link>
                                ))}
                            </section>
                        )}
                        <nav aria-label="Services" className="grid grid-cols-4 gap-2">
                            <button
                                type="button"
                                onClick={() => setBookingOpen(true)}
                                className="flex min-h-[92px] flex-col items-center justify-center gap-2 rounded-2xl bg-pd-surface-2 px-1 py-3 text-center text-pd-text transition-transform active:scale-95"
                            >
                                <span className="grid h-11 w-11 place-items-center rounded-2xl bg-pd-accent text-pd-accent-ink shadow-[0_6px_14px_rgba(8,127,91,0.3)]">
                                    <Car size={24} strokeWidth={1.8} aria-hidden="true" />
                                </span>
                                <span className="text-[12px] font-bold leading-tight">{t("pHome.tabRide")}</span>
                            </button>
                            <Link
                                href="/passenger/parcels"
                                className="relative flex min-h-[92px] flex-col items-center justify-center gap-2 rounded-2xl bg-pd-surface-2 px-1 py-3 text-center text-pd-text transition-transform active:scale-95"
                            >
                                <span className="grid h-11 w-11 place-items-center rounded-2xl bg-pd-accent-soft text-pd-accent-text">
                                    <Package size={24} strokeWidth={1.8} aria-hidden="true" />
                                </span>
                                <span className="text-[12px] font-bold leading-tight">{t("pHome.tabParcel")}</span>
                                <ParcelActivityBar token={token} role="PASSENGER" variant="badge" />
                            </Link>
                            <Link
                                href="/passenger/buy-deliver"
                                className="flex min-h-[92px] flex-col items-center justify-center gap-2 rounded-2xl bg-pd-surface-2 px-1 py-3 text-center text-pd-text transition-transform active:scale-95"
                            >
                                <span className="grid h-11 w-11 place-items-center rounded-2xl bg-pd-accent-soft text-pd-accent-text">
                                    <ShoppingBag size={24} strokeWidth={1.8} aria-hidden="true" />
                                </span>
                                <span className="text-[12px] font-bold leading-tight">{t("pHome.tabBuyDeliver")}</span>
                            </Link>
                            <Link
                                href="/passenger/rentals"
                                className="flex min-h-[92px] flex-col items-center justify-center gap-2 rounded-2xl bg-pd-surface-2 px-1 py-3 text-center text-pd-text transition-transform active:scale-95"
                            >
                                <span className="grid h-11 w-11 place-items-center rounded-2xl bg-pd-accent-soft text-pd-accent-text">
                                    <Car size={24} strokeWidth={1.8} aria-hidden="true" />
                                </span>
                                <span className="text-[12px] font-bold leading-tight">{t("pHome.tabRentals")}</span>
                            </Link>
                        </nav>
                    </div>
                </div>
            )}

            <section
                aria-hidden={!bookingOpen || fullScreenMap || Boolean(activeRide)}
                inert={!bookingOpen || fullScreenMap || Boolean(activeRide)}
                aria-label="Book a ride"
                // While a location search is active with the keyboard
                // open, pin the sheet to the visible viewport (above
                // the keyboard) instead of its full layout height.
                style={bookingSheetSearchStyle}
                className={`absolute inset-x-0 bottom-[calc(68px+env(safe-area-inset-bottom))] top-0 z-30 flex flex-col bg-pd-surface shadow-xl transition-transform duration-300 ease-out ${(!bookingOpen || fullScreenMap || activeRide) ? "pointer-events-none translate-y-[120%]" : ""}`}
            >
                <div className="flex shrink-0 items-center justify-between border-b border-pd-line px-5 pb-3 pt-[max(16px,env(safe-area-inset-top))]">
                    {bookStep === "where" ? (
                        <button type="button" onClick={() => setBookingOpen(false)} aria-label="Back to map"
                            className="flex h-12 w-12 items-center justify-center rounded-xl bg-pd-surface-2">
                            <ChevronDown size={24} />
                        </button>
                    ) : (
                        <button type="button" onClick={() => goStep(bookStep === "fare" ? "ride" : "where")} aria-label="Previous step"
                            className="flex h-12 w-12 items-center justify-center rounded-xl bg-pd-surface-2">
                            <ArrowLeft size={22} />
                        </button>
                    )}
                    <div className="text-center">
                        <strong className="block text-base font-extrabold">
                            {bookStep === "where" ? say("Where are you going?", "کہاں جانا ہے؟") : bookStep === "ride" ? say("Choose your ride", "سواری چنیں") : say("Set your fare", "کرایہ طے کریں")}
                        </strong>
                        <span className="mt-1 flex items-center justify-center gap-1.5" role="img"
                            aria-label={`Step ${bookStep === "where" ? 1 : bookStep === "ride" ? 2 : 3} of 3`}>
                            {["where", "ride", "fare"].map((id) => (
                                <span key={id} className={`h-1.5 w-8 rounded-full ${id === bookStep ? "bg-pd-accent" : "bg-pd-surface-3"}`} />
                            ))}
                        </span>
                    </div>
                    <span className="w-12" />
                </div>

                <div className={`min-h-0 flex-1 px-4 pb-3 sm:px-6 ${destinationSearchMode ? "flex flex-col overflow-hidden" : "overflow-y-auto overscroll-contain"}`}>
                    <div className={`mx-auto w-full max-w-lg ${destinationSearchMode ? "flex min-h-0 flex-1 flex-col" : ""}`}>

                        {bookStep === "where" && savedPlaces.length > 0 && !destinationSearchMode && (
                            <div className="mb-3">
                                <button
                                    type="button"
                                    onClick={() => setShowSavedPlaces((value) => !value)}
                                    className="flex w-full items-center gap-2.5 rounded-xl border border-pd-line bg-pd-surface-2 px-3.5 py-2.5 text-left text-pd-text transition-colors hover:bg-pd-surface-3"
                                >
                                    <Star size={20} className="shrink-0 text-pd-accent-text" aria-hidden="true" />
                                    <span className="flex-1 text-sm font-semibold">
                                        Saved Places
                                    </span>
                                    <span className="rounded-md bg-pd-surface-2 px-2 py-0.5 text-[11px] font-bold text-pd-text-2">
                                        {savedPlaces.length}
                                    </span>
                                    <ChevronDown
                                        size={17}
                                        className={`shrink-0 text-pd-muted transition-transform duration-200 ${showSavedPlaces ? "rotate-180" : ""
                                            }`}
                                    />
                                </button>

                                {showSavedPlaces && (
                                    <div className="mt-2 overflow-hidden rounded-xl border border-pd-line">
                                        {savedPlaces.map((place, index) => (
                                            <div
                                                key={place._id}
                                                className={`flex items-center gap-3 bg-pd-surface px-3 py-3 ${index ? "border-t border-pd-line" : ""
                                                    }`}
                                            >
                                                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-pd-surface-2 text-pd-accent-text" aria-hidden="true">
                                                    {place.type === "HOME" ? <House size={18} /> :
                                                        place.type === "WORK" ? <Briefcase size={18} /> : <Star size={18} />}
                                                </span>

                                                <span className="min-w-0 flex-1 truncate text-sm font-medium text-pd-text">
                                                    {place.name}
                                                </span>

                                                <button
                                                    type="button"
                                                    aria-label={`Delete ${place.name}`}
                                                    onClick={async () => {
                                                        setDeletingPlace(place);
                                                        return;

                                                        try {
                                                            await apiRequest(`/saved-places/${place._id}`, {
                                                                method: "DELETE",
                                                                token,
                                                            });

                                                            setSavedPlaces((previous) =>
                                                                previous.filter((item) => item._id !== place._id)
                                                            );
                                                            setNotification("Saved place deleted.");
                                                        } catch (error) {
                                                            setNotification(error.message);
                                                        }
                                                    }}
                                                    className="shrink-0 text-xs font-semibold text-pd-danger"
                                                >
                                                    Delete
                                                </button>

                                                <button
                                                    type="button"
                                                    aria-label={`Rename ${place.name}`}
                                                    onClick={async () => {
                                                        setEditingPlace(place);
                                                        setEditPlaceName(place.name);
                                                        return;

                                                        try {
                                                            const result = await apiRequest(`/saved-places/${place._id}`, {
                                                                method: "PATCH",
                                                                token,
                                                                body: JSON.stringify({ name }),
                                                            });

                                                            setSavedPlaces((previous) =>
                                                                previous.map((item) =>
                                                                    item._id === place._id ? result.place : item
                                                                )
                                                            );
                                                            setNotification("Saved place updated.");
                                                        } catch (error) {
                                                            setNotification(error.message);
                                                        }
                                                    }}
                                                    className="shrink-0 text-xs font-semibold text-[#087F5B]"
                                                >
                                                    Edit
                                                </button>

                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        setManualPickup(true);
                                                        setUserLocation({
                                                            latitude: place.latitude,
                                                            longitude: place.longitude,
                                                        });
                                                        setPickupAddress(place.name);
                                                        setRoute(null);
                                                        setFare(null);
                                                        setShowSavedPlaces(false);
                                                    }}
                                                    className="rounded-lg bg-pd-surface-2 px-2.5 py-2 text-xs font-semibold text-pd-text"
                                                >
                                                    Pickup
                                                </button>

                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        setDestination({
                                                            latitude: place.latitude,
                                                            longitude: place.longitude,
                                                            name: place.name,
                                                            display_name: place.name,
                                                        });
                                                        setDestinationQuery(place.name);
                                                        setDestinationSelected(true);
                                                        setSearchResults([]);
                                                        setRoute(null);
                                                        setFare(null);
                                                        setShowSavedPlaces(false);
                                                    }}
                                                    className="rounded-lg bg-[#087F5B] px-2.5 py-2 text-xs font-bold text-white"
                                                >
                                                    Drop
                                                </button>
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </div>
                        )}

                        {bookStep === "where" && (<>
                        <div className={`rounded-2xl border border-pd-line bg-pd-surface shadow-[0_4px_18px_rgba(17,17,17,0.05)] ${destinationSearchMode ? "shrink-0" : ""}`}>
                            {/* While picking a destination, the pickup row
                                collapses so results get the room (it
                                returns untouched on selection/clear). */}
                            <div className={`px-3.5 py-3 ${destinationSearchMode ? "hidden" : ""}`}>
                                <PickupLocationSearch
                                    token={token}
                                    currentLocation={userLocation}
                                    pickupAddress={pickupAddress || (locating ? t("pHome.detectingLocation") : "")}
                                    disabled={Boolean(activeRide) || booking}
                                    onUseGPS={locateMe}
                                    onEditingChange={handlePickupSearchChange}
                                    onSelect={(place) => {
                                        setManualPickup(true);
                                        setPickupAddress(place.name);
                                        setUserLocation({
                                            latitude: place.latitude,
                                            longitude: place.longitude,
                                        });
                                        setRoute(null);
                                        setFare(null);
                                    }}
                                />
                            </div>
                            <div className={`relative mx-3.5 border-t border-pd-line ${destinationSearchMode ? "hidden" : ""}`}>
                                <span className="absolute -top-3 left-[9px] h-6 border-l-2 border-dotted border-pd-line-strong" aria-hidden="true" />
                            </div>
                            <label className="flex items-center gap-3 px-3.5 py-3">
                                <span className="flex h-5 w-5 shrink-0 items-center justify-center" aria-hidden="true">
                                    <span className="h-3.5 w-3.5 rounded-[4px] bg-pd-danger" />
                                </span>
                                <span className="min-w-0 flex-1">
                                    <span className="block text-[11px] font-semibold uppercase tracking-wide text-pd-faint">{t("pHome.destination")}</span>
                                    <input
                                        type="text"
                                        value={destinationQuery}
                                        onFocus={() => setDestinationFocused(true)}
                                        // Delayed so a tap on a search result
                                        // lands before the layout restores.
                                        onBlur={() => setTimeout(() => setDestinationFocused(false), 150)}
                                        onChange={(e) => {
                                            setDestinationQuery(e.target.value);
                                            setDestination(null);
                                            setDestinationSelected(false);
                                        }}
                                        placeholder={t("pHome.whereTo")}
                                        className="w-full min-w-0 bg-transparent text-[15px] font-semibold outline-none placeholder:font-medium placeholder:text-pd-faint"
                                    />
                                </span>
                                {destinationQuery ? (
                                    <button
                                        type="button"
                                        aria-label={t("pHome.clearDestination")}
                                        onClick={() => {
                                            setDestinationQuery("");
                                            setDestination(null);
                                            setDestinationSelected(false);
                                        }}
                                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-pd-surface-2 text-pd-muted"
                                    >
                                        <X size={15} />
                                    </button>
                                ) : (
                                    <button
                                        type="button"
                                        aria-label={t("pHome.chooseOnMap")}
                                        onClick={() => startMapPick("destination")}
                                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-pd-surface-2 text-pd-text hover:bg-pd-surface-3"
                                    >
                                        <Crosshair size={16} />
                                    </button>
                                )}
                            </label>
                        </div>

                        {searching && (
                            <div className="mt-2 space-y-2" aria-label="Searching locations">
                                <div className="rx-shimmer h-14 rounded-xl" />
                                <div className="rx-shimmer h-14 rounded-xl" />
                            </div>
                        )}
                        {!searching && searchResults.length > 0 && (
                            <ul className={`rx-slide-up mt-3 overflow-y-auto overscroll-contain rounded-2xl border border-pd-line bg-pd-surface shadow-[0_12px_36px_rgba(17,17,17,0.09)] ${destinationSearchMode ? "min-h-0 flex-1" : "max-h-[45dvh]"}`} aria-label="Destination search results">
                                {searchResults.map((place, index) => (
                                    <li key={place.place_id || index} className="border-b border-pd-line last:border-b-0">
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setDestination(place);
                                                setDestinationSelected(true);
                                                setDestinationQuery(place.name);
                                                setSearchResults([]);
                                            }}
                                            className="flex w-full items-center gap-3 px-4 py-3.5 text-left transition-colors hover:bg-pd-surface-2 focus-visible:outline-2 focus-visible:outline-[#087F5B]"
                                        >
                                            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-pd-surface-2">
                                                <MapPin size={19} className="text-pd-text" aria-hidden="true" />
                                            </span>
                                            <span className="min-w-0 flex-1">
                                                <span className="block truncate text-[15px] font-bold text-pd-text">{place.shortName || place.name || t("pHome.selectedLocation")}</span>
                                                <span className="mt-1 block truncate text-xs text-pd-muted" title={place.display_name}>
                                                    {place.city || place.subtitle || t("pHome.nearbyPlace")}
                                                </span>
                                            </span>
                                            {placeDistanceKm(userLocation, place) != null && (
                                                <span className="shrink-0 text-xs font-bold tabular-nums text-pd-muted">
                                                    {placeDistanceKm(userLocation, place) < 1
                                                        ? `${Math.round(placeDistanceKm(userLocation, place) * 1000)} m`
                                                        : `${placeDistanceKm(userLocation, place).toFixed(1)} km`}
                                                </span>
                                            )}
                                        </button>
                                    </li>
                                ))}
                            </ul>
                        )}

                        {!searching && destinationQuery.trim().length >= 3 && !destinationSelected && searchResults.length === 0 && (
                            <div className="mt-3 rounded-2xl bg-pd-surface-2 px-4 py-4 text-sm text-pd-muted">
                                No matching places found. Try the business name with its area or city.
                            </div>
                        )}

                        <div className={destinationSearchMode ? "hidden" : "mt-3"}>
                            <RideStopsEditor
                                stops={stops}
                                onChange={(nextStops) => {
                                    setStops(nextStops);
                                    setRoute(null);
                                    setFare(null);
                                }}
                                token={token}
                                pickup={userLocation}
                                disabled={Boolean(activeRide) || booking}
                                onEditingChange={handleStopSearchChange}
                            />
                        </div>


                        {citySupported === false && !destinationSearchMode && (
                            <p className="mt-3 rounded-2xl border border-amber-200 bg-pd-warning-soft p-3 text-sm text-pd-warning">
                                {focusCities.length
                                    ? say(
                                        `Safar is running in ${focusCities.join(" and ")} right now. Choose a pickup there.`,
                                        `سفر ابھی ${focusCities.join(" اور ")} میں چل رہی ہے۔ وہاں کی جگہ چنیں۔`
                                    )
                                    : say(
                                        "Safar does not run at this pickup yet. Choose another pickup.",
                                        "اس جگہ ابھی سفر نہیں چلتی۔ دوسری جگہ چنیں۔"
                                    )}
                            </p>
                        )}

                        {routeLoading && !destinationSearchMode && (
                            <div className="mt-5 space-y-3" aria-label="Calculating route">
                                <div className="grid grid-cols-3 gap-2">
                                    {[0, 1, 2].map((item) => <div key={item} className="rx-shimmer h-16 rounded-2xl" />)}
                                </div>
                                <div className="grid grid-cols-4 gap-2">
                                    {VEHICLES.map((vehicle) => <div key={vehicle.id} className="rx-shimmer h-24 rounded-2xl" />)}
                                </div>
                            </div>
                        )}

                        </>)}

                        {route && !destinationSearchMode && (
                            <div className="rx-slide-up mt-5 space-y-4">
                                {bookStep === "where" && (
                                    <p className="flex items-center justify-center gap-2 rounded-2xl bg-pd-accent-soft px-4 py-3 text-base font-extrabold text-pd-accent-text">
                                        <RouteIcon size={20} aria-hidden="true" />
                                        {route.distanceKm} km · {t("pHome.minutes", { count: route.durationMinutes })}
                                    </p>
                                )}
                                {bookStep === "fare" && (
                                    <div className="grid grid-cols-3 gap-2">
                                        <TripStat
                                            icon={RouteIcon}
                                            label={tripType === "ROUND_TRIP" ? t("pHome.roundTripDistance") : t("pHome.distance")}
                                            value={`${route.distanceKm} km`}
                                        />
                                        <TripStat icon={Clock} label={t("pHome.duration")} value={t("pHome.minutes", { count: route.durationMinutes })} />
                                        <TripStat icon={MapPin} label={t("pHome.arriveBy")} value={formatArrival(route.durationMinutes, offerClock)} />
                                    </div>
                                )}

                                {bookStep === "ride" && (<>
                                <div>
                                    <h2 className="mb-2.5 text-sm font-bold uppercase tracking-wide text-pd-muted">{t("pHome.tripType")}</h2>
                                    <div className="grid grid-cols-2 gap-2">
                                        {[
                                            { id: "ONE_WAY", label: t("pHome.oneWay") },
                                            { id: "ROUND_TRIP", label: t("pHome.roundTrip") },
                                        ].map((option) => (
                                            <button
                                                key={option.id}
                                                type="button"
                                                onClick={() => setTripType(option.id)}
                                                aria-pressed={tripType === option.id}
                                                className={`rounded-2xl border-2 px-4 py-3 text-sm font-bold ${tripType === option.id
                                                    ? "border-pd-ink bg-[#087F5B] text-white"
                                                    : "border-pd-line bg-pd-surface text-pd-muted"
                                                    }`}
                                            >
                                                {option.label}
                                            </button>
                                        ))}
                                    </div>
                                    {tripType === "ROUND_TRIP" && (
                                        <p className="mt-2 text-xs text-pd-muted">
                                            {t("pHome.roundTripHint")}
                                        </p>
                                    )}
                                </div>

                                <div>
                                    <h2 className="mb-2.5 text-sm font-bold uppercase tracking-wide text-pd-muted">{t("pHome.chooseRide")}</h2>
                                    <div className="grid grid-cols-4 gap-2" role="radiogroup" aria-label={t("pHome.vehicleType")}>
                                        {VEHICLES.map((vehicle) => (
                                            <VehicleOption
                                                key={vehicle.id}
                                                vehicle={vehicle}
                                                selected={vehicleType === vehicle.id}
                                                onSelect={() => setVehicleType(vehicle.id)}
                                            />
                                        ))}
                                    </div>
                                    <p className="mt-2 text-xs font-medium text-pd-muted">{selectedVehicle.name} · {selectedVehicle.description}</p>
                                </div>

                                <div className="flex items-center justify-between rounded-2xl bg-pd-surface-2 px-4 py-3">
                                    <span className="flex items-center gap-2 text-sm font-bold">
                                        <Users size={17} aria-hidden="true" /> {t("pHome.passengers")}
                                    </span>
                                    <div className="flex items-center gap-3">
                                        <button
                                            type="button"
                                            aria-label={t("pHome.fewerPassengers")}
                                            disabled={passengerCount <= 1}
                                            onClick={() => setPassengerCount((count) => Math.max(1, count - 1))}
                                            className="flex h-9 w-9 items-center justify-center rounded-full bg-pd-surface shadow-sm transition-transform active:scale-95 disabled:opacity-40"
                                        >
                                            <Minus size={16} />
                                        </button>
                                        <span className="w-4 text-center text-base font-extrabold tabular-nums" aria-live="polite">{passengerCount}</span>
                                        <button
                                            type="button"
                                            aria-label={t("pHome.morePassengers")}
                                            disabled={passengerCount >= selectedVehicle.seats}
                                            onClick={() => setPassengerCount((count) => Math.min(selectedVehicle.seats, count + 1))}
                                            className="flex h-9 w-9 items-center justify-center rounded-full bg-pd-surface shadow-sm transition-transform active:scale-95 disabled:opacity-40"
                                        >
                                            <Plus size={16} />
                                        </button>
                                    </div>
                                </div>

                                </>)}

                                {bookStep === "fare" && (<>
                                <div className="rounded-2xl bg-pd-surface-2 p-4">
                                    <div className="flex items-center justify-between">
                                        <p className="text-sm font-bold">{t("pHome.offerYourFare")}</p>
                                        {fare && (
                                            <button
                                                type="button"
                                                onClick={() => setProposedFare(String(fare.suggestedFare))}
                                                className="text-xs font-medium text-pd-muted hover:text-pd-text"
                                            >
                                                {t("pHome.recommended")} <span className="font-bold text-pd-text">{formatPKR(fare.suggestedFare)}</span>
                                            </button>
                                        )}
                                    </div>

                                    {fareLoading ? (
                                        <div className="rx-shimmer mt-3 h-16 rounded-xl" aria-label="Calculating fare" />
                                    ) : fare ? (
                                        <>
                                            <div className="mt-3 flex items-center gap-2">
                                                <button
                                                    type="button"
                                                    aria-label={`Decrease fare by ${FARE_STEP}`}
                                                    onClick={() => adjustFare(-FARE_STEP)}
                                                    className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-pd-surface shadow-sm transition-transform active:scale-95"
                                                >
                                                    <Minus size={20} />
                                                </button>
                                                <label className="flex h-14 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-xl bg-pd-surface px-3 shadow-sm focus-within:ring-2 focus-within:ring-pd-text">
                                                    <span className="text-base font-bold text-pd-muted">PKR</span>
                                                    <span className="sr-only">{t("pHome.yourFareOffer")}</span>
                                                    <input
                                                        type="text"
                                                        inputMode="numeric"
                                                        value={proposedFare}
                                                        onChange={(e) => setProposedFare(e.target.value)}
                                                        className="w-24 min-w-0 bg-transparent text-center text-2xl font-extrabold tabular-nums outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                                                    />
                                                </label>
                                                <button
                                                    type="button"
                                                    aria-label={`Increase fare by ${FARE_STEP}`}
                                                    onClick={() => adjustFare(FARE_STEP)}
                                                    className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-pd-surface shadow-sm transition-transform active:scale-95"
                                                >
                                                    <Plus size={20} />
                                                </button>
                                            </div>
                                            <p className={`mt-2.5 text-center text-xs font-medium ${fareDelta < 0 ? "text-pd-warning" : "text-pd-muted"}`}>
                                                {fareDelta < 0
                                                    ? t("pHome.fareHintLow")
                                                    : fareDelta > 0
                                                        ? t("pHome.fareHintHigh")
                                                        : t("pHome.fareHintOk")}
                                            </p>
                                        </>
                                    ) : (
                                        <p className="mt-2 text-sm text-pd-muted">{t("pHome.fareUnavailable")}</p>
                                    )}
                                </div>

                                <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-pd-muted">
                                    <span className="flex items-center gap-1.5 rounded-full bg-pd-surface-2 px-3 py-1.5">
                                        <Banknote size={14} aria-hidden="true" /> {t("pHome.cash")}
                                    </span>
                                    <span className="flex items-center gap-1.5 rounded-full bg-pd-surface-2 px-3 py-1.5">
                                        <ShieldCheck size={14} aria-hidden="true" /> {t("pHome.verifiedDrivers")}
                                    </span>
                                </div>
                                </>)}
                            </div>
                        )}
                    </div>
                </div>

                <div className={`shrink-0 border-t border-pd-line bg-pd-surface px-4 pb-4 pt-3 sm:px-6 ${destinationSearchMode ? "hidden" : ""}`}>
                    <div className="mx-auto max-w-lg">
                        {bookStep !== "ride" && bookingHint && <p className="mb-2 text-center text-xs font-medium text-pd-muted">{bookingHint}</p>}
                        {bookStep === "fare" ? (
                            <button
                                type="button"
                                onClick={bookRide}
                                disabled={!canBook}
                                className="flex h-16 w-full items-center justify-center gap-2 rounded-2xl bg-pd-accent text-lg font-extrabold text-pd-accent-ink shadow-[0_8px_24px_rgba(8,127,91,0.35)] transition-all active:scale-[0.98] disabled:opacity-60 disabled:shadow-none"
                            >
                                {booking
                                    ? t("pHome.requesting")
                                    : activeRide
                                        ? t("pHome.rideRequested")
                                        : fare && fareIsValid ? `${t("pHome.findDriver")} · ${formatPKR(fareValue)}` : t("pHome.findDriver")}
                                {!booking && <ArrowRight size={22} aria-hidden="true" />}
                            </button>
                        ) : (
                            <button
                                type="button"
                                onClick={() => goStep(bookStep === "where" ? "ride" : "fare")}
                                disabled={bookStep === "where" && (!route || routeLoading || citySupported === false)}
                                className="flex h-16 w-full items-center justify-center gap-2 rounded-2xl bg-pd-accent text-lg font-extrabold text-pd-accent-ink shadow-[0_8px_24px_rgba(8,127,91,0.35)] transition-all active:scale-[0.98] disabled:opacity-60 disabled:shadow-none"
                            >
                                {bookStep === "where" ? say("Next: choose your ride", "آگے: سواری چنیں") : say("Next: set your fare", "آگے: کرایہ طے کریں")}
                                <ArrowRight size={22} aria-hidden="true" />
                            </button>
                        )}
                    </div>
                </div>
            </section>

            {activeRide && fullScreenMap && (
                <div className="pointer-events-none absolute inset-x-4 bottom-[calc(84px+env(safe-area-inset-bottom))] z-30 mx-auto max-w-lg space-y-2">
                    <div role="status" aria-live="polite" className="rounded-2xl border border-pd-line bg-pd-elevated px-4 py-3 shadow-xl backdrop-blur-sm">
                        <div className="flex items-center gap-3">
                            <span className="relative flex h-3 w-3 shrink-0 rounded-full bg-[#087F5B] ring-4 ring-[#087F5B]/20">
                                {searchingForDriver && <span className="absolute inset-0 animate-ping rounded-full bg-[#087F5B] opacity-60" />}
                            </span>
                            <div className="min-w-0 flex-1">
                                <p className="truncate text-sm font-extrabold text-pd-text">
                                    {searchingForDriver
                                        ? validOffers.length > 0
                                            ? (validOffers.length > 1 ? t("pHome.driverOffersReceived", { count: validOffers.length }) : t("pHome.driverOfferReceived", { count: validOffers.length }))
                                            : t("pHome.searchingDrivers")
                                        : activeRide.status === "DRIVER_SELECTED" ? t("pHome.driverConfirmed")
                                            : activeRide.status === "DRIVER_EN_ROUTE" ? t("pHome.driverHeading")
                                                : activeRide.status === "DRIVER_ARRIVED" ? t("pHome.driverArrived")
                                                    : activeRide.status === "TRIP_STARTED" ? t("pHome.tripInProgress")
                                                        : t("pHome.rideStatus")}
                                </p>
                                <p className="truncate text-xs text-pd-muted">
                                    {searchingForDriver
                                        ? validOffers.length > 0 ? t("pHome.viewCompareOffers") : t("pHome.onlineWithinRange", { count: onlineNearby })
                                        : activeRide.status === "DRIVER_ARRIVED" ? t("pHome.meetDriver")
                                            : liveRoute?.distanceKm != null
                                                ? t("pHome.kmRemaining", { km: liveRoute.distanceKm, min: liveRoute.durationMinutes })
                                                : driverLocationFresh ? t("pHome.liveLocation") : driverLocation ? t("pHome.lastKnownLocation") : t("pHome.waitingLocation")}
                                </p>
                            </div>
                            {rideAssigned && (
                                <button type="button" aria-label={t("pHome.messageDriver")} title={t("pHome.messageDriver")}
                                    onClick={() => { markMessagesRead(); setMapChatOpen(true); }}
                                    className="pointer-events-auto relative flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-pd-surface-2 text-pd-text">
                                    <MessageCircle size={19} />
                                    {unreadMessages > 0 && <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-[#087F5B] px-1 text-[11px] font-extrabold text-white ring-2 ring-pd-surface">{unreadMessages === 99 ? "99+" : unreadMessages}</span>}
                                </button>
                            )}
                            <button type="button" onClick={() => { setMapChatOpen(false); setFullScreenMap(false); }}
                                className="pointer-events-auto shrink-0 rounded-xl bg-[#087F5B] px-3 py-2 text-xs font-extrabold text-white">
                                {validOffers.length > 0 && searchingForDriver ? t("pHome.viewOffers") : t("pHome.details")}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {activeRide && waitingStart && waitingSettings && !mapChatOpen && (
                <div
                    role="status"
                    aria-live="off"
                    className="absolute inset-x-4 top-[calc(max(16px,env(safe-area-inset-top))+80px)] z-30 mx-auto max-w-md rounded-2xl border border-amber-200 bg-pd-surface p-4 shadow-xl"
                >
                    <p className="text-sm font-extrabold">
                        ⏱ Driver is waiting · {Math.floor(waitingSeconds / 60)}m {waitingSeconds % 60}s
                    </p>

                    {overtimeMinutes > 0 ? (
                        <div className="mt-2 text-sm font-bold text-pd-danger">
                            <p>⚠️ Overtime charges are applying!</p>
                            <p>
                                {activeRide.status === "DRIVER_ARRIVED"
                                    ? "Your driver is waiting at pickup."
                                    : activeRide.tripType === "ROUND_TRIP" &&
                                        (activeRide.stopsCompleted || 0) ===
                                        (activeRide.stops?.length || 0) - 1
                                        ? "Your driver is waiting at the outbound destination."
                                        : "Your driver is waiting at a trip stop."}
                            </p>
                            <p>Rs. {waitingRate}/minute</p>
                            <p>Extra charge: Rs. {liveWaitingCharge.toFixed(2)}</p>
                        </div>
                    ) : (
                        <div className="mt-2 text-xs font-semibold text-pd-warning">
                            <p>
                                Free waiting remaining: {Math.max(
                                    0,
                                    freeWaitingMinutes * 60 - waitingSeconds
                                )} seconds
                            </p>
                            <p>After free time: Rs. {waitingRate}/minute</p>
                        </div>
                    )}
                </div>
            )}

            {activeRide && rideAssigned && fullScreenMap && mapChatOpen && (
                <RideChat
                    rideId={activeRide._id}
                    token={token}
                    userId={user?._id || user?.id}
                    directOpen
                    onClose={() => setMapChatOpen(false)}
                    driverPhone={activeRide?.driverId?.userId?.phone || activeRide?.driverId?.phone || activeRide?.driver?.phone || ""}
                />
            )}

            {activeRide && !fullScreenMap && searchingForDriver && (
                <DriverSearchSheet
                    ride={activeRide}
                    offers={validOffers}
                    onlineDrivers={onlineNearby}
                    radiusKm={nearbyDrivers.radiusKm}
                    clock={offerClock}
                    busyId={selectingOfferId}
                    onAccept={acceptOffer}
                    onReject={rejectOffer}
                    onCancel={cancelRide}
                    onRaiseFare={raiseRideFare}
                    raisingFare={raisingFare}
                    cancelling={cancelling}
                    onShowMap={() => setFullScreenMap(true)}
                    token={token}
                    pickupLabel={pickupLabel}
                    destinationLabel={destinationLabel}
                />
            )}

            {activeRide && !fullScreenMap && !searchingForDriver && (
                <RideJourneyExperience
                    ride={activeRide}
                    offers={validOffers}
                    busyId={selectingOfferId}
                    onAccept={acceptOffer}
                    onReject={rejectOffer}
                    onCancel={cancelRide}
                    cancelling={cancelling}
                    onShowMap={() => setFullScreenMap(true)}
                    notification={notification}
                    chat={ASSIGNED_STATUSES.includes(activeRide.status)
                        ? <RideChat rideId={activeRide._id} token={token} userId={user?._id || user?.id} /> : null}
                    locationUpdatedAt={driverLocationUpdatedAt}
                    token={token}
                    routeInfo={liveRoute}
                    driverLocationFresh={driverLocationFresh}
                    pickupLabel={pickupLabel}
                    destinationLabel={destinationLabel}
                />
            )}

            {completedRideId && !reviewSubmitted && (
                <TripCompletedDialog
                    key={completedRideId}
                    rideId={completedRideId}
                    ride={completedRide}
                    token={token}
                    pickupLabel={placeLabel(completedRide?.pickup, pickupAddress || "Pickup point")}
                    destinationLabel={placeLabel(
                        completedRide?.tripType === "ROUND_TRIP"
                            ? completedRide.stops?.[completedRide.stops.length - 1] || completedRide.destination
                            : completedRide?.destination,
                        destinationQuery || "Destination"
                    )}
                    onFinish={finishCompletedTrip}
                />
            )}
            <MobileBottomNav role="PASSENGER" />
        </main>
    );
}

function TripStat({ icon: Icon, label, value }) {
    return (
        <div className="rounded-2xl bg-pd-surface-2 px-3 py-2.5">
            <p className="flex items-center gap-1 text-[11px] font-semibold text-pd-muted">
                <Icon size={12} aria-hidden="true" /> {label}
            </p>
            <p className="mt-0.5 truncate text-sm font-extrabold tabular-nums">{value}</p>
        </div>
    );
}

function VehicleOption({ vehicle, selected, onSelect }) {
    const { name, seats, Icon } = vehicle;
    return (
        <button
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={onSelect}
            className={`relative flex flex-col items-center gap-1 rounded-2xl border-2 px-1 py-3 transition-all active:scale-95 ${selected
                ? "border-pd-ink bg-pd-accent-soft"
                : "border-transparent bg-pd-surface-2 hover:bg-pd-surface-3"
                }`}
        >
            {selected && (
                <span className="absolute right-1.5 top-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-pd-ink">
                    <Check size={10} className="text-[#087F5B]" strokeWidth={3} />
                </span>
            )}
            <span className={`flex h-10 w-10 items-center justify-center rounded-full ${selected ? "bg-[#087F5B] text-white" : "bg-pd-surface"}`}>
                <Icon size={22} strokeWidth={1.9} aria-hidden="true" />
            </span>
            <span className="text-xs font-bold">{name}</span>
            <span className="flex items-center gap-0.5 text-[10px] font-medium text-pd-muted">
                <Users size={10} aria-hidden="true" /> {seats}
            </span>
        </button>
    );
}

function BookingPeek({ destinationLabel, route, onOpen }) {
    // Same T-10 defect class: t() was called with no hook in scope.
    const { t } = useLanguage();
    return (
        <button
            type="button"
            onClick={onOpen}
            className={`rx-sheet-in absolute inset-x-3 bottom-[calc(80px+env(safe-area-inset-bottom))] z-20 mx-auto flex max-w-lg items-center gap-3 rounded-2xl bg-pd-surface p-3 text-left ${FLOATING_SHADOW}`}
        >
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#087F5B] text-white">
                <MapPin size={20} aria-hidden="true" />
            </span>
            <span className="min-w-0 flex-1">
                <span className="block text-xs font-semibold text-pd-muted">{destinationLabel ? "Your trip" : "Ready to ride?"}</span>
                <span className="block truncate text-[15px] font-bold">{destinationLabel || t("ride.whereTo")}</span>
            </span>
            {route && <span className="shrink-0 text-xs font-bold text-pd-muted">{route.distanceKm} km · {route.durationMinutes} min</span>}
            <ChevronUp size={20} className="shrink-0" aria-hidden="true" />
            <span className="sr-only">Open booking panel</span>
        </button>
    );
}

function MapPickBanner({ target, onCancel }) {
    return (
        <>
            <div className="rx-slide-down absolute inset-x-4 top-[calc(max(16px,env(safe-area-inset-top))+64px)] z-40 mx-auto flex max-w-md items-center gap-3 rounded-2xl bg-pd-ink p-3 pl-4 text-pd-ink-text shadow-xl">
                <Crosshair size={20} className="shrink-0 text-[#087F5B]" aria-hidden="true" />
                <p className="min-w-0 flex-1 text-sm font-semibold">
                    Tap the map to set your {target === "pickup" ? "pickup point" : "destination"}
                </p>
                <button
                    type="button"
                    onClick={onCancel}
                    className="h-9 shrink-0 rounded-xl bg-white/10 px-3 text-xs font-bold hover:bg-white/20"
                >
                    Cancel
                </button>
            </div>
            <div className="pointer-events-none absolute left-1/2 top-1/2 z-10 -translate-x-1/2 -translate-y-1/2" aria-hidden="true">
                <span className="block h-10 w-10 rounded-full border-2 border-dashed border-pd-ink/50" />
            </div>
        </>
    );
}

function DriverSearchSheet({
    ride, offers, onlineDrivers, radiusKm, clock, busyId, onAccept, onReject, onCancel,
    cancelling, onShowMap, token, pickupLabel, destinationLabel, onRaiseFare, raisingFare,
}) {
    const say = useSay();
    const [localStart, setLocalStart] = useState(() => Date.now());
    useEffect(() => { setLocalStart(Date.now()); }, [ride._id]);
    const createdAt = ride.createdAt ? new Date(ride.createdAt).getTime() : NaN;
    const startedAt = Number.isFinite(createdAt) ? createdAt : localStart;
    const elapsedMs = Math.max(0, clock - startedAt);
    const vehicle = getVehicle(ride.vehicleType);
    const VehicleIcon = vehicle?.Icon || Car;
    const sortedOffers = [...offers].sort((a, b) => Number(a.price) - Number(b.price));
    const hasOffers = sortedOffers.length > 0;
    const searchingLong = !hasOffers && elapsedMs >= LONG_SEARCH_MS;

    const title = hasOffers
        ? say(
            `${sortedOffers.length} offer${sortedOffers.length > 1 ? "s" : ""} for you`,
            `آپ کے لیے ${sortedOffers.length} آفر`
        )
        : say("Asking drivers near you", "قریبی ڈرائیوروں سے پوچھ رہے ہیں");
    const subtitle = hasOffers
        ? say("Choose the one that suits you", "جو مناسب لگے وہ چنیں")
        : onlineDrivers > 0
            ? say(
                `${onlineDrivers} online driver${onlineDrivers > 1 ? "s" : ""} can see your request`,
                `${onlineDrivers} آن لائن ڈرائیور آپ کی درخواست دیکھ رہے ہیں`
            )
            : say("This can take a few minutes", "اس میں چند منٹ لگ سکتے ہیں");

    return (
        <section
            aria-label="Finding your drivers"
            className="rx-sheet-in absolute inset-x-0 bottom-[calc(68px+env(safe-area-inset-bottom))] z-20 flex max-h-[calc(78dvh-68px)] flex-col rounded-t-[28px] bg-pd-surface shadow-[0_-16px_48px_rgba(17,17,17,0.18)]"
        >
            <div className="mx-auto w-full max-w-lg shrink-0 px-4 sm:px-6">
                <button
                    type="button"
                    onClick={onShowMap}
                    aria-label="Minimise and show map"
                    className="mx-auto mb-4 mt-3 block h-1.5 w-10 rounded-full bg-pd-surface-3"
                />
                <div className="flex items-center gap-4">
                    <div className="relative flex h-14 w-14 shrink-0 items-center justify-center" aria-hidden="true">
                        {!hasOffers && (
                            <>
                                <span className="rx-radar absolute inset-0 rounded-full bg-[#087F5B]" />
                                <span className="rx-radar rx-radar-delay absolute inset-0 rounded-full bg-[#087F5B]" />
                            </>
                        )}
                        <span className="relative flex h-14 w-14 items-center justify-center rounded-full bg-pd-ink">
                            {hasOffers
                                ? <Users size={24} className="text-[#087F5B]" />
                                : <Radio size={24} className="text-[#087F5B]" />}
                        </span>
                    </div>
                    <div className="min-w-0 flex-1" aria-live="polite">
                        <h2 className="truncate text-xl font-extrabold tracking-tight">{title}</h2>
                        <p className="mt-0.5 text-sm text-pd-muted">{subtitle}</p>
                    </div>
                    <button
                        type="button"
                        onClick={onShowMap}
                        aria-label="View map"
                        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-pd-surface-2 transition-colors hover:bg-pd-surface-3"
                    >
                        <MapIcon size={19} />
                    </button>
                </div>

                <div className="mt-4 h-1 overflow-hidden rounded-full bg-pd-surface-2" role="progressbar" aria-label="Searching for drivers" aria-busy="true">
                    <div className="rx-indeterminate h-full w-2/5 rounded-full bg-pd-ink" />
                </div>

                <div className="mt-3 flex items-center justify-between text-xs font-semibold text-pd-muted">
                    <span className="flex items-center gap-1.5">
                        <span className="relative flex h-2 w-2">
                            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-500 opacity-75" />
                            <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
                        </span>
                        {say(`Within ${radiusKm} km`, `${radiusKm} کلومیٹر کے اندر`)}
                    </span>
                    <span className="flex items-center gap-1 tabular-nums">
                        <Clock size={12} aria-hidden="true" /> {formatClock(elapsedMs)}
                    </span>
                </div>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-5 pt-4 sm:px-6">
                <div className="mx-auto max-w-lg">
                    {hasOffers ? (
                        <ul className="space-y-3">
                            {sortedOffers.map((offer, index) => (
                                <li key={getOfferId(offer)}>
                                    <OfferCard
                                        offer={offer}
                                        requestedPrice={Number(ride.requestedPrice)}
                                        rideVehicleType={ride.vehicleType}
                                        isBest={index === 0 && sortedOffers.length > 1}
                                        clock={clock}
                                        busyId={busyId}
                                        onAccept={onAccept}
                                        onReject={onReject}
                                        token={token}
                                    />
                                </li>
                            ))}
                        </ul>
                    ) : (
                        <NearbyDriversWaiting onlineDrivers={onlineDrivers} radiusKm={radiusKm} vehicleType={ride.vehicleType} />
                    )}

                    {!hasOffers && (
                        <RaiseFare
                            fare={Number(ride.requestedPrice)}
                            highlight={searchingLong}
                            busy={raisingFare}
                            onRaise={onRaiseFare}
                        />
                    )}

                    <div className="mt-4 rounded-2xl border border-pd-line p-4">
                        <div className="flex gap-3">
                            <div className="flex flex-col items-center pt-1" aria-hidden="true">
                                <span className="h-3 w-3 rounded-full border-[3px] border-pd-ink" />
                                <span className="my-1 w-0.5 flex-1 rounded-full bg-pd-surface-3" />
                                <span className="h-3 w-3 rounded-[3px] bg-pd-danger" />
                            </div>
                            <div className="min-w-0 flex-1 space-y-3">
                                <div>
                                    <p className="text-[11px] font-semibold uppercase tracking-wide text-pd-faint">Pickup</p>
                                    <p className="truncate text-sm font-semibold" title={pickupLabel}>{pickupLabel}</p>
                                </div>
                                {(ride.stops || []).length > 0 && (
                                    <p className="text-xs font-semibold text-pd-muted">
                                        + {ride.stops.length} stop{ride.stops.length > 1 ? "s" : ""}
                                    </p>
                                )}
                                <div>
                                    <p className="text-[11px] font-semibold uppercase tracking-wide text-pd-faint">
                                        {ride.tripType === "ROUND_TRIP" ? "Return to Pickup" : "Drop-off"}
                                    </p>
                                    <p className="truncate text-sm font-semibold" title={ride.tripType === "ROUND_TRIP" ? pickupLabel : destinationLabel}>
                                        {ride.tripType === "ROUND_TRIP" ? pickupLabel : destinationLabel}
                                    </p>
                                </div>
                            </div>
                        </div>
                        <div className="mt-4 flex items-center justify-between border-t border-pd-line pt-3">
                            <span className="flex items-center gap-2 text-sm font-semibold text-pd-text-2">
                                <VehicleIcon size={18} aria-hidden="true" />
                                {vehicle?.name || "Ride"}
                                <span className="text-pd-faint">·</span>
                                <Banknote size={16} aria-hidden="true" /> Cash
                            </span>
                            <span className="rounded-full bg-pd-accent-soft px-3 py-1 text-sm font-extrabold">
                                {formatPKR(ride.requestedPrice)}
                            </span>
                        </div>
                    </div>

                    <button
                        type="button"
                        onClick={onCancel}
                        disabled={cancelling}
                        className="mt-4 flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-pd-surface-2 text-sm font-bold text-pd-danger transition-colors hover:bg-pd-danger-soft disabled:opacity-50"
                    >
                        <X size={18} aria-hidden="true" />
                        {cancelling ? "Cancelling..." : "Cancel request"}
                    </button>
                </div>
            </div>
        </section>
    );
}

// One tap to offer more while the search keeps running.
function RaiseFare({ fare, highlight, busy, onRaise }) {
    const say = useSay();
    const step = fare >= 500 ? 50 : 20;

    return (
        <div className={`mt-3 rounded-2xl p-4 ${highlight ? "bg-pd-warning-soft" : "bg-pd-surface-2"}`}>
            <p className="text-sm font-bold">
                {highlight
                    ? say("No offer yet. A little more often helps.", "ابھی آفر نہیں آئی۔ تھوڑا زیادہ کرایہ مدد کرتا ہے۔")
                    : say("Want a driver sooner? Raise your fare.", "جلدی ڈرائیور چاہیے؟ کرایہ بڑھائیں۔")}
            </p>
            <div className="mt-3 grid grid-cols-2 gap-2">
                {[step, step * 2].map((extra) => (
                    <button
                        key={extra}
                        type="button"
                        disabled={busy}
                        onClick={() => onRaise(fare + extra)}
                        className="min-h-12 rounded-xl border border-pd-line-strong bg-pd-surface text-base font-extrabold tabular-nums text-pd-text transition-transform active:scale-[0.98] disabled:opacity-50"
                    >
                        {formatPKR(fare + extra)}
                    </button>
                ))}
            </div>
        </div>
    );
}

function NearbyDriversWaiting({ onlineDrivers, radiusKm, vehicleType }) {
    const say = useSay();
    const visibleAvatars = Math.min(Math.max(onlineDrivers, 0), 5);
    const VehicleIcon = getVehicle(vehicleType)?.Icon || Car;

    if (onlineDrivers === 0) {
        return (
            <div className="flex items-start gap-3 rounded-2xl bg-pd-surface-2 p-4">
                <Bell size={22} className="mt-0.5 shrink-0 text-pd-accent-text" aria-hidden="true" />
                <div>
                    <p className="text-base font-bold">
                        {say("You can close the app", "آپ ایپ بند کر سکتے ہیں")}
                    </p>
                    <p className="mt-1 text-sm leading-relaxed text-pd-muted">
                        {say(
                            "Your request stays open for 30 minutes. You get a notification as soon as a driver sends an offer.",
                            "آپ کی درخواست 30 منٹ کھلی رہے گی۔ ڈرائیور کی آفر آتے ہی آپ کو نوٹیفکیشن ملے گا۔"
                        )}
                    </p>
                </div>
            </div>
        );
    }

    return (
        <div>
            <div className="flex items-center gap-3 rounded-2xl bg-pd-surface-2 p-4">
                <div className="flex -space-x-2.5" aria-hidden="true">
                    {Array.from({ length: visibleAvatars }).map((_, index) => (
                        <span
                            key={index}
                            className="rx-slide-up flex h-9 w-9 items-center justify-center rounded-full border-2 border-pd-line bg-pd-ink"
                            style={{ animationDelay: `${index * 90}ms` }}
                        >
                            <VehicleIcon size={15} className="text-[#087F5B]" />
                        </span>
                    ))}
                    {onlineDrivers > visibleAvatars && (
                        <span className="flex h-9 w-9 items-center justify-center rounded-full border-2 border-pd-line bg-pd-surface text-[11px] font-extrabold">
                            +{onlineDrivers - visibleAvatars}
                        </span>
                    )}
                </div>
                <p className="min-w-0 text-xs font-medium leading-relaxed text-pd-text-2">
                    {onlineDrivers} driver{onlineDrivers > 1 ? "s are" : " is"} online within range and can see your request. Map pins show approximate areas only.
                </p>
            </div>

            <div className="mt-3 space-y-2.5" aria-hidden="true">
                {[0, 1].map((item) => (
                    <div key={item} className="flex items-center gap-3 rounded-2xl border border-pd-line p-3.5" style={{ opacity: 1 - item * 0.4 }}>
                        <div className="rx-shimmer h-11 w-11 shrink-0 rounded-full" />
                        <div className="flex-1 space-y-2">
                            <div className="rx-shimmer h-3 w-2/5 rounded-full" />
                            <div className="rx-shimmer h-2.5 w-3/5 rounded-full" />
                        </div>
                        <div className="rx-shimmer h-7 w-16 rounded-lg" />
                    </div>
                ))}
            </div>
        </div>
    );
}

function OfferCard({ offer, requestedPrice, rideVehicleType, isBest, clock, busyId, onAccept, onReject, token }) {
    const [showProfile, setShowProfile] = useState(false);
    const offerId = getOfferId(offer);
    const driver = describeDriver(offer.driverId);
    const name = driver.name || "Driver";
    const price = Number(offer.price);
    const priceDiff = Number.isFinite(requestedPrice) ? price - requestedPrice : 0;
    const VehicleIcon = getVehicle(driver.vehicleType || rideVehicleType)?.Icon || Car;

    const expiresAt = offer.expiresAt ? new Date(offer.expiresAt).getTime() : null;
    const createdAt = offer.createdAt ? new Date(offer.createdAt).getTime() : null;
    const remainingMs = expiresAt ? Math.max(0, expiresAt - clock) : null;
    const windowMs = expiresAt && createdAt && expiresAt > createdAt ? expiresAt - createdAt : DEFAULT_OFFER_WINDOW_MS;
    const remainingRatio = remainingMs != null ? Math.min(1, remainingMs / windowMs) : null;
    const urgent = remainingMs != null && remainingMs < 15000;

    const eta = offer.etaMinutes ?? offer.eta ?? offer.arrivalMinutes;
    const distance = offer.distanceKm ?? offer.driverDistanceKm;
    const busy = Boolean(busyId);
    const thisBusy = String(busyId) === offerId;

    return (
        <article
            className={`rx-slide-up overflow-hidden rounded-2xl border bg-pd-surface shadow-[0_4px_18px_rgba(17,17,17,0.06)] ${isBest ? "border-pd-ink" : "border-pd-line"}`}
            aria-label={`Offer from ${name}, ${formatPKR(price)}`}
        >
            {remainingRatio != null && (
                <div className="h-1 bg-pd-surface-2" aria-hidden="true">
                    <div
                        className={`h-full transition-[width] duration-1000 ease-linear ${urgent ? "bg-pd-danger" : "bg-pd-ink"}`}
                        style={{ width: `${remainingRatio * 100}%` }}
                    />
                </div>
            )}

            <div className="p-4">
                <div className="flex items-start gap-3">
                    <span className="relative shrink-0" aria-hidden="true">
                        <span className="flex h-12 w-12 items-center justify-center rounded-full bg-pd-ink text-sm font-extrabold text-[#087F5B]">
                            {getInitials(name)}
                        </span>
                        <span className="absolute -bottom-1 -right-1 flex h-6 w-6 items-center justify-center rounded-full border-2 border-pd-surface bg-[#087F5B] text-white">
                            <VehicleIcon size={12} />
                        </span>
                    </span>
                    <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                            <p className="truncate text-base font-bold">{name}</p>
                            {isBest && (
                                <span className="shrink-0 rounded-full bg-[#087F5B] px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-white">
                                    Best price
                                </span>
                            )}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-pd-muted">
                            <span className="flex items-center gap-1 font-semibold text-pd-text">
                                <Star size={12} className="fill-[#F5A524] text-[#F5A524]" aria-hidden="true" />
                                {driver.rating != null ? Number(driver.rating).toFixed(1) : "New"}
                            </span>
                            {driver.trips != null && <span>{driver.trips} trips</span>}
                            {driver.vehicleText && <span className="truncate">{driver.vehicleText}</span>}
                        </div>
                        {driver.plate && (
                            <span className="mt-1.5 inline-block rounded-md border border-pd-line bg-pd-surface-2 px-1.5 py-0.5 font-mono text-[11px] font-bold tracking-wider">
                                {driver.plate}
                            </span>
                        )}
                    </div>
                    <div className="shrink-0 text-right">
                        <p className="text-xl font-extrabold tabular-nums tracking-tight">{formatPKR(price)}</p>
                        {priceDiff !== 0 && Number.isFinite(priceDiff) && (
                            <p className={`text-[11px] font-bold ${priceDiff > 0 ? "text-pd-warning" : "text-pd-success"}`}>
                                {priceDiff > 0 ? `+${priceDiff}` : priceDiff} vs your fare
                            </p>
                        )}
                        {priceDiff === 0 && <p className="text-[11px] font-bold text-pd-success">Your fare</p>}
                    </div>
                </div>

                {(eta != null || distance != null || remainingMs != null) && (
                    <div className="mt-3 flex flex-wrap items-center gap-2 text-xs font-semibold">
                        {eta != null && (
                            <span className="flex items-center gap-1 rounded-full bg-pd-surface-2 px-2.5 py-1">
                                <Clock size={12} aria-hidden="true" /> {eta} min away
                            </span>
                        )}
                        {distance != null && (
                            <span className="flex items-center gap-1 rounded-full bg-pd-surface-2 px-2.5 py-1">
                                <Navigation size={12} aria-hidden="true" /> {Number(distance).toFixed(1)} km
                            </span>
                        )}
                        {remainingMs != null && (
                            <span className={`ml-auto tabular-nums ${urgent ? "text-pd-danger" : "text-pd-muted"}`} aria-live="off">
                                Expires in {formatClock(remainingMs)}
                            </span>
                        )}
                    </div>
                )}

                {driver.id && (
                    <div className="mt-3">
                        <button
                            type="button"
                            onClick={() => setShowProfile((value) => !value)}
                            aria-expanded={showProfile}
                            className="flex items-center gap-1 text-xs font-bold text-pd-text-2 hover:text-pd-text"
                        >
                            {showProfile ? "Hide driver profile" : "View driver profile"}
                            <ChevronDown size={14} className={`transition-transform ${showProfile ? "rotate-180" : ""}`} aria-hidden="true" />
                        </button>
                        {showProfile && (
                            <div className="mt-2 rounded-xl bg-pd-surface-2 p-2">
                                <DriverProfileCard driverId={driver.id} token={token} />
                            </div>
                        )}
                    </div>
                )}

                <div className="mt-4 flex gap-2">
                    <button
                        type="button"
                        disabled={busy}
                        onClick={() => onReject(offerId)}
                        className="h-12 flex-1 rounded-xl bg-pd-surface-2 text-sm font-bold text-pd-text-2 transition-colors hover:bg-pd-surface-3 disabled:opacity-50"
                    >
                        Decline
                    </button>
                    <button
                        type="button"
                        disabled={busy}
                        onClick={() => onAccept(offerId)}
                        className="flex h-12 flex-[2] items-center justify-center gap-1.5 rounded-xl bg-[#087F5B] text-sm font-extrabold text-white shadow-[0_6px_18px_rgba(8,127,91,0.3)] transition-all active:scale-[0.98] disabled:opacity-50"
                    >
                        {thisBusy ? "Please wait..." : <>Accept for {formatPKR(price)}</>}
                    </button>
                </div>
            </div>
        </article>
    );
}

function TripCompletedDialog({ rideId, ride, token, pickupLabel, destinationLabel, onFinish }) {
    const [step, setStep] = useState("summary");
    const vehicle = getVehicle(ride?.vehicleType);
    const VehicleIcon = vehicle?.Icon || Car;
    const driver = describeDriver(ride?.driverId);
    const fare = ride?.finalPrice ?? ride?.requestedPrice;
    const distanceKm = Number(ride?.distanceKm);
    const stopCount = Array.isArray(ride?.stops) ? ride.stops.length : 0;

    return (
        <div
            className="fixed inset-0 z-[90] flex items-end justify-center bg-pd-scrim px-3 pb-3 backdrop-blur-sm sm:items-center sm:py-8"
            role="dialog"
            aria-modal="true"
            aria-label={step === "summary" ? "Trip completed" : "Rate your driver"}
        >
            <div className="rx-sheet-in max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-[28px] bg-pd-surface p-5 shadow-2xl">
                {step === "summary" ? (
                    <>
                        <div className="text-center">
                            <span className="mx-auto mb-3 flex h-16 w-16 items-center justify-center rounded-full bg-[#087F5B]">
                                <Check size={30} strokeWidth={3} className="text-pd-accent-ink" aria-hidden="true" />
                            </span>
                            <h2 className="text-xl font-extrabold tracking-tight">You&apos;ve arrived!</h2>
                            <p className="mt-1 text-sm text-pd-muted">Thanks for riding with us.</p>
                        </div>

                        {fare != null && (
                            <div className="mt-5 rounded-2xl border border-pd-line bg-pd-surface-2 p-4 text-center">
                                <p className="text-xs font-semibold text-pd-muted">Total fare · Cash</p>
                                <p className="mt-1 text-3xl font-extrabold tabular-nums text-pd-accent-text">{formatPKR(fare)}</p>
                            </div>
                        )}

                        <div className="mt-4 rounded-2xl border border-pd-line p-4">
                            <div className="flex gap-3">
                                <div className="flex flex-col items-center pt-1" aria-hidden="true">
                                    <span className="h-3 w-3 rounded-full border-[3px] border-pd-ink" />
                                    <span className="my-1 w-0.5 flex-1 rounded-full bg-pd-surface-3" />
                                    <span className="h-3 w-3 rounded-[3px] bg-pd-danger" />
                                </div>
                                <div className="min-w-0 flex-1 space-y-2.5">
                                    <p className="truncate text-sm font-semibold" title={pickupLabel}>{pickupLabel}</p>
                                    {stopCount > 0 && <p className="text-xs font-semibold text-pd-muted">{stopCount} stop{stopCount > 1 ? "s" : ""} on the way</p>}
                                    <p className="truncate text-sm font-semibold" title={destinationLabel}>{destinationLabel}</p>
                                </div>
                            </div>
                            <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-pd-line pt-3 text-xs font-semibold text-pd-text-2">
                                <span className="flex items-center gap-1.5 rounded-full bg-pd-surface-2 px-2.5 py-1">
                                    <VehicleIcon size={13} aria-hidden="true" /> {vehicle?.name || "Ride"}
                                </span>
                                {Number.isFinite(distanceKm) && distanceKm > 0 && (
                                    <span className="flex items-center gap-1.5 rounded-full bg-pd-surface-2 px-2.5 py-1">
                                        <RouteIcon size={13} aria-hidden="true" /> {distanceKm} km
                                    </span>
                                )}
                                {driver.name && (
                                    <span className="flex items-center gap-1.5 rounded-full bg-pd-surface-2 px-2.5 py-1">
                                        <UserRound size={13} aria-hidden="true" /> {driver.name}
                                    </span>
                                )}
                            </div>
                        </div>

                        <button
                            type="button"
                            onClick={() => setStep("rate")}
                            className="mt-5 flex h-14 w-full items-center justify-center gap-2 rounded-2xl bg-[#087F5B] text-base font-extrabold text-white transition-transform active:scale-[0.98]"
                        >
                            <Star size={18} aria-hidden="true" /> Rate your driver
                        </button>
                        <button
                            type="button"
                            onClick={() => onFinish({ rated: false })}
                            className="mt-2 w-full rounded-2xl bg-pd-surface-2 py-3.5 font-bold text-pd-text-2 transition-colors hover:bg-pd-surface-3"
                        >
                            Done
                        </button>
                    </>
                ) : (
                    <>
                        <div className="mb-4 text-center">
                            <span className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-full bg-pd-ink text-sm font-extrabold text-[#087F5B]" aria-hidden="true">
                                {getInitials(driver.name)}
                            </span>
                            <h2 className="text-xl font-extrabold tracking-tight">How was {driver.name || "your driver"}?</h2>
                            <p className="mt-1 text-sm text-pd-muted">Your review is optional and helps other passengers.</p>
                        </div>
                        <DriverRating rideId={rideId} token={token} onSuccess={() => onFinish({ rated: true })} />
                        <button
                            type="button"
                            onClick={() => onFinish({ rated: false })}
                            className="mt-3 w-full rounded-2xl bg-pd-surface-2 py-3.5 font-bold text-pd-text-2 transition-colors hover:bg-pd-surface-3"
                        >
                            Skip for now
                        </button>
                    </>
                )}
            </div>
        </div>
    );
}
