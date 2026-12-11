
import 'leaflet/dist/leaflet.css'
import L from 'leaflet'
import { MapContainer, TileLayer, Marker, Popup } from 'react-leaflet'
import { useEffect, useMemo, useRef, useState } from 'react'
import './App.css'

const API = 'http://127.0.0.1:8000'

const categories = [
  'Cooked Food', 'Packaged Food', 'Fruits and Vegetables',
  'Bakery Items', 'Dairy Products'
]

const foodMarkerIcon = L.icon({
  iconUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-icon.png',
  iconRetinaUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-icon-2x.png',
  shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-shadow.png',
  iconSize: [25, 41],
  iconAnchor: [12, 41]
})

function isExpired(deadline) {
  return new Date(deadline).getTime() <= Date.now()
}

function Status({ value }) {
  return <span className={`status ${value}`}>{value}</span>
}

async function apiRequest(path, options = {}) {
  const response = await fetch(`${API}${path}`, options)
  const result = await response.json()
  if (!response.ok) throw new Error(result.detail || 'Something went wrong')
  return result
}

function FoodMap({ foods = [], userLocation }) {
  const mappedFoods = foods.filter(f => f.latitude != null && f.longitude != null)

  const center = userLocation
    ? [userLocation.latitude, userLocation.longitude]
    : mappedFoods.length
      ? [Number(mappedFoods[0].latitude), Number(mappedFoods[0].longitude)]
      : [12.9716, 77.5946]

  return (
    <div className="food-map">
      <MapContainer center={center} zoom={12} scrollWheelZoom style={{ height: '380px', width: '100%', borderRadius: '16px' }}>
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />
        {mappedFoods.map(food => (
          <Marker key={food.id} position={[Number(food.latitude), Number(food.longitude)]} icon={foodMarkerIcon}>
            <Popup>
              <strong>{food.food_name}</strong><br />
              {food.quantity} servings available<br />
              {food.location}<br />
              {food.ready_at && <>Ready: {new Date(food.ready_at).toLocaleString()}<br /></>}
              <a href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(food.location)}`} target="_blank" rel="noreferrer">Get directions</a>
            </Popup>
          </Marker>
        ))}
      </MapContainer>
      {mappedFoods.length === 0 && <p className="map-note">No mapped food listings yet. Add a complete pickup address when publishing a donation.</p>}
    </div>
  )
}

/* Live tracking panel used by both provider and NGO dashboards */
function TrackingPanel({ request, user, onMessage }) {
  const [tracking, setTracking] = useState(null)
  const [eta, setEta] = useState('')
  const [sharing, setSharing] = useState(false)
  const watchRef = useRef(null)

  const requestId = request.id

  async function loadTracking() {
    try {
      const data = await apiRequest(`/tracking/${requestId}`)
      setTracking(data)
      if (data.estimated_arrival) setEta(data.estimated_arrival)
    } catch (error) {
      console.error(error)
    }
  }

  useEffect(() => {
    loadTracking()
    const timer = setInterval(loadTracking, 5000)

    return () => {
      clearInterval(timer)
      if (watchRef.current !== null && navigator.geolocation) {
        navigator.geolocation.clearWatch(watchRef.current)
      }
    }
  }, [requestId])

  async function startTracking() {
    try {
      await apiRequest(`/tracking/start/${requestId}?carrier_id=${user.user_id}`, {
        method: 'POST'
      })
      onMessage('Live tracking started. Now share your GPS location.')
      await loadTracking()
    } catch (error) {
      onMessage(error.message)
    }
  }

  function startGPSSharing() {
    if (!navigator.geolocation) {
      onMessage('GPS is not supported by this browser.')
      return
    }

    if (!tracking?.tracking_active) {
      onMessage('Start live tracking first.')
      return
    }

    if (watchRef.current !== null) {
      setSharing(true)
      return
    }

    setSharing(true)

    watchRef.current = navigator.geolocation.watchPosition(
      async position => {
        try {
          await apiRequest(`/tracking/update/${requestId}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              carrier_id: user.user_id,
              latitude: position.coords.latitude,
              longitude: position.coords.longitude,
              estimated_arrival: eta || null
            })
          })
          loadTracking()
        } catch (error) {
          onMessage(error.message)
        }
      },
      error => {
        setSharing(false)
        onMessage(
          error.code === 1
            ? 'Please allow location permission in your browser.'
            : 'Unable to get your GPS location.'
        )
      },
      { enableHighAccuracy: true, maximumAge: 3000, timeout: 15000 }
    )
  }

  function stopGPSSharing() {
    if (watchRef.current !== null) {
      navigator.geolocation.clearWatch(watchRef.current)
      watchRef.current = null
    }
    setSharing(false)
  }

  async function completeDelivery() {
    try {
      stopGPSSharing()
      await apiRequest(`/tracking/stop/${requestId}?carrier_id=${user.user_id}`, {
        method: 'PUT'
      })
      onMessage('Delivery completed!')
      loadTracking()
    } catch (error) {
      onMessage(error.message)
    }
  }

  if (request.status !== 'accepted' && request.status !== 'collected') {
    return null
  }

  return (
    <div className="tracking-panel" style={{
      marginTop: 15,
      padding: 15,
      border: '1px solid #dce8dc',
      borderRadius: 14,
      background: '#f8fbf7',
      width: '100%'
    }}>
      <h4 style={{ margin: '0 0 10px' }}>📍 Live food tracking</h4>

      {tracking?.pickup_status === 'delivered' || request.status === 'collected' ? (
        <p>✅ Delivery completed</p>
      ) : tracking?.tracking_active ? (
        <>
          <p style={{ color: '#26834b' }}>🟢 Live tracking is active</p>

          {tracking.estimated_arrival && (
            <p>🕒 Estimated arrival: {new Date(tracking.estimated_arrival).toLocaleString()}</p>
          )}

          {tracking.latitude != null && tracking.longitude != null ? (
            <>
              <p>Latest location updated: {tracking.tracking_updated_at ? new Date(tracking.tracking_updated_at).toLocaleTimeString() : 'Just now'}</p>
              <div style={{ height: 250, width: '100%', overflow: 'hidden', borderRadius: 12 }}>
                <MapContainer
                  key={`${requestId}-${tracking.latitude}-${tracking.longitude}`}
                  center={[tracking.latitude, tracking.longitude]}
                  zoom={15}
                  style={{ height: '250px', width: '100%' }}
                  scrollWheelZoom
                >
                  <TileLayer
                    attribution='&copy; OpenStreetMap'
                    url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
                  />
                  <Marker position={[tracking.latitude, tracking.longitude]} icon={foodMarkerIcon}>
                    <Popup>Food is travelling here</Popup>
                  </Marker>
                </MapContainer>
              </div>
            </>
          ) : (
            <p>Waiting for the carrier to share their GPS location...</p>
          )}

          <label style={{ display: 'block', marginTop: 12 }}>Estimated arrival time</label>
          <input
            type="datetime-local"
            value={eta}
            onChange={e => setEta(e.target.value)}
            style={{ maxWidth: 280 }}
          />

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
            {!sharing ? (
              <button type="button" className="card-action" onClick={startGPSSharing}>📍 Share my GPS location</button>
            ) : (
              <button type="button" className="refresh-button" onClick={stopGPSSharing}>Stop GPS sharing on this device</button>
            )}
            <button type="button" className="delete-button" onClick={completeDelivery}>Complete delivery</button>
          </div>
          <small>Both dashboards refresh the tracking location every 5 seconds. Keep this page open while sharing GPS.</small>
        </>
      ) : request.status === 'accepted' ? (
        <>
          <p>Food request accepted. Tracking has not started yet.</p>
          <button type="button" className="card-action" onClick={startTracking}>▶ Start Live Tracking</button>
        </>
      ) : (
        <p>Tracking is not active.</p>
      )}
    </div>
  )
}

function App() {
  const [user, setUser] = useState(null)
  const [isRegister, setIsRegister] = useState(false)
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [role, setRole] = useState('provider')

  const [foodName, setFoodName] = useState('')
  const [quantity, setQuantity] = useState('')
  const [category, setCategory] = useState('Cooked Food')
  const [location, setLocation] = useState('')
  const [deadline, setDeadline] = useState('')
  const [readyAt, setReadyAt] = useState('')
  const [pickupSlots, setPickupSlots] = useState([])

  const [foodList, setFoodList] = useState([])
  const [availableFood, setAvailableFood] = useState([])
  const [requests, setRequests] = useState([])
  const [myRequests, setMyRequests] = useState([])
  const [requestQuantities, setRequestQuantities] = useState({})
  const [selectedSlots, setSelectedSlots] = useState({})
  const [editingId, setEditingId] = useState(null)

  const [search, setSearch] = useState('')
  const [filterCategory, setFilterCategory] = useState('All')
  const [message, setMessage] = useState('')
  const [activePage, setActivePage] = useState('Dashboard')
  const [loading, setLoading] = useState(false)
  const [userLocation, setUserLocation] = useState(null)
  const [gettingLocation, setGettingLocation] = useState(false)

  const isNGO = user?.role === 'ngo'
  const currentFood = isNGO ? availableFood : foodList
  const currentRequests = isNGO ? myRequests : requests

  const filteredFood = useMemo(() => {
    return availableFood
      .filter(food =>
        food.food_name?.toLowerCase().includes(search.toLowerCase()) ||
        food.location?.toLowerCase().includes(search.toLowerCase())
      )
      .filter(food => filterCategory === 'All' || food.category === filterCategory)
      .filter(food => !isExpired(food.deadline))
  }, [availableFood, search, filterCategory])

  const analytics = useMemo(() => {
    const totalServings = currentFood.reduce((sum, food) => sum + Number(food.quantity || 0), 0)
    const availableCount = currentFood.filter(food => food.status === 'available' && !isExpired(food.deadline)).length
    const pending = currentRequests.filter(r => r.status === 'pending').length
    const accepted = currentRequests.filter(r => r.status === 'accepted').length
    const collected = currentRequests.filter(r => r.status === 'collected').length
    const rejected = currentRequests.filter(r => r.status === 'rejected').length
    const categoryData = categories.map(item => ({
      name: item,
      count: currentFood.filter(food => food.category === item).length
    }))
    const maxCategory = Math.max(1, ...categoryData.map(item => item.count))

    return {
      totalServings, availableCount, pending, accepted, collected, rejected,
      categoryData, maxCategory, totalRequests: currentRequests.length
    }
  }, [currentFood, currentRequests])

  const recentFood = useMemo(() => {
    return [...currentFood].sort((a, b) => Number(b.id) - Number(a.id)).slice(0, 5)
  }, [currentFood])

  async function loadFood() {
    try {
      setFoodList(await apiRequest(`/my-food/${user.user_id}`))
    } catch (error) {
      setMessage(error.message)
    }
  }

  async function loadAvailableFood() {
    try {
      let path = '/available-food'
      if (userLocation) path += `?lat=${userLocation.latitude}&lng=${userLocation.longitude}`
      setAvailableFood(await apiRequest(path))
    } catch (error) {
      setMessage(error.message)
    }
  }

  async function loadRequests() {
    try {
      setRequests(await apiRequest(`/provider-requests/${user.user_id}`))
    } catch (error) {
      setMessage(error.message)
    }
  }

  async function loadMyRequests() {
    try {
      setMyRequests(await apiRequest(`/my-requests/${user.user_id}`))
    } catch (error) {
      setMessage(error.message)
    }
  }

  async function refreshData() {
    if (!user) return
    setLoading(true)
    if (isNGO) await Promise.all([loadAvailableFood(), loadMyRequests()])
    else await Promise.all([loadFood(), loadRequests()])
    setLoading(false)
  }

  useEffect(() => {
    if (user) refreshData()
  }, [user])

  useEffect(() => {
    if (!user) return
    const socket = new WebSocket('ws://127.0.0.1:8000/ws')

    socket.onmessage = () => {
      if (user.role === 'provider') {
        loadFood()
        loadRequests()
      } else {
        loadAvailableFood()
        loadMyRequests()
      }
    }

    socket.onerror = () => console.log('WebSocket connection unavailable')
    return () => socket.close()
  }, [user])

  useEffect(() => {
    if (!message) return
    const timer = setTimeout(() => setMessage(''), 4000)
    return () => clearTimeout(timer)
  }, [message])

  useEffect(() => {
    if (user?.role === 'ngo' && userLocation) loadAvailableFood()
  }, [userLocation])

  function getMyLocation() {
    if (!navigator.geolocation) {
      setMessage('Location is not supported by this browser.')
      return
    }

    setGettingLocation(true)
    navigator.geolocation.getCurrentPosition(
      position => {
        setUserLocation({
          latitude: position.coords.latitude,
          longitude: position.coords.longitude
        })
        setGettingLocation(false)
        setMessage('Your location has been added. Nearby listings will appear first.')
      },
      () => {
        setGettingLocation(false)
        setMessage('Could not access your location. Please allow location permission.')
      },
      { enableHighAccuracy: true, timeout: 10000 }
    )
  }

  async function handleRegister(e) {
    e.preventDefault()
    try {
      await apiRequest('/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, email, password, role })
      })
      setMessage('Registration successful! Please sign in.')
      setIsRegister(false)
      setPassword('')
    } catch (error) {
      setMessage(error.message)
    }
  }

  async function handleLogin(e) {
    e.preventDefault()
    try {
      const result = await apiRequest('/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password })
      })
      setUser(result)
      setMessage('')
      setActivePage('Dashboard')
    } catch (error) {
      setMessage(error.message)
    }
  }

  async function saveFood(e) {
    e.preventDefault()

    let latitude = null
    let longitude = null

    try {
      const geoResponse = await fetch(`${API}/geocode?address=${encodeURIComponent(location.trim())}`)
      const coordinates = await geoResponse.json()
      if (!geoResponse.ok) throw new Error(coordinates.detail || 'Location not found.')
      latitude = coordinates.latitude
      longitude = coordinates.longitude
    } catch (error) {
      setMessage(error.message || 'Could not find this location.')
      return
    }

    const data = {
      provider_id: user.user_id,
      food_name: foodName,
      quantity: Number(quantity),
      category,
      location,
      deadline,
      ready_at: readyAt || null,
      pickup_slots: pickupSlots,
      latitude,
      longitude
    }

    try {
      const url = editingId ? `/food/${editingId}` : '/add-food'
      await apiRequest(url, {
        method: editingId ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data)
      })

      setMessage(editingId ? 'Donation updated!' : 'Food donation published!')
      resetFoodForm()
      loadFood()
    } catch (error) {
      setMessage(error.message)
    }
  }

  function resetFoodForm() {
    setEditingId(null)
    setFoodName('')
    setQuantity('')
    setCategory('Cooked Food')
    setLocation('')
    setDeadline('')
    setReadyAt('')
    setPickupSlots([])
  }

  function startEdit(food) {
    setEditingId(food.id)
    setFoodName(food.food_name)
    setQuantity(food.quantity)
    setCategory(food.category)
    setLocation(food.location)
    setDeadline(food.deadline)
    setReadyAt(food.ready_at || '')
    setPickupSlots(food.pickup_slots || [])
    setActivePage('Add donation')
  }

  async function deleteFood(foodId) {
    if (!window.confirm('Are you sure you want to delete this donation?')) return
    try {
      await apiRequest(`/food/${foodId}/${user.user_id}`, { method: 'DELETE' })
      setMessage('Food listing deleted.')
      loadFood()
    } catch (error) {
      setMessage(error.message)
    }
  }

  function addPickupSlot() {
    setPickupSlots(prev => [...prev, ''])
  }

  function updatePickupSlot(index, value) {
    setPickupSlots(prev => prev.map((slot, i) => i === index ? value : slot))
  }

  function removePickupSlot(index) {
    setPickupSlots(prev => prev.filter((_, i) => i !== index))
  }

  async function requestFood(foodId) {
    const amount = Number(requestQuantities[foodId])
    const food = availableFood.find(item => item.id === foodId)
    const slot = selectedSlots[foodId] || ''

    if (!food || isExpired(food.deadline)) {
      setMessage('This food listing has expired.')
      return
    }

    if (food.ready_at && new Date(food.ready_at) > new Date()) {
      setMessage(`This food will be ready at ${new Date(food.ready_at).toLocaleString()}.`)
      return
    }

    if (!amount || amount <= 0 || amount > food.quantity) {
      setMessage('Enter a valid quantity within the available amount.')
      return
    }

    if (food.pickup_slots?.length && !slot) {
      setMessage('Please select a pickup time.')
      return
    }

    try {
      await apiRequest('/request-food', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          food_id: foodId,
          ngo_id: user.user_id,
          requested_quantity: amount,
          pickup_slot: slot || null
        })
      })
      setMessage('Food request submitted!')
      setRequestQuantities(prev => ({ ...prev, [foodId]: '' }))
      setSelectedSlots(prev => ({ ...prev, [foodId]: '' }))
      loadAvailableFood()
      loadMyRequests()
    } catch (error) {
      setMessage(error.message)
    }
  }

  async function decideRequest(requestId, decision) {
    try {
      await apiRequest(`/requests/${requestId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: decision })
      })
      setMessage(`Request ${decision}.`)
      loadRequests()
      loadFood()
    } catch (error) {
      setMessage(error.message)
    }
  }

  async function collectFood(requestId) {
    try {
      await apiRequest(`/collect/${requestId}/${user.user_id}`, { method: 'PUT' })
      setMessage('Collection marked successfully!')
      loadMyRequests()
    } catch (error) {
      setMessage(error.message)
    }
  }

  function logout() {
    setUser(null)
    setMessage('')
    setSearch('')
    setFilterCategory('All')
    setActivePage('Dashboard')
    setUserLocation(null)
    resetFoodForm()
  }

  function renderAnalytics() {
    const statusData = [
      { label: 'Pending', count: analytics.pending, color: 'pending-bar' },
      { label: 'Accepted', count: analytics.accepted, color: 'available-bar' },
      { label: 'Collected', count: analytics.collected, color: 'collected-bar' },
      { label: 'Rejected', count: analytics.rejected, color: 'expired-bar' }
    ]
    const maxStatus = Math.max(1, ...statusData.map(item => item.count))

    return (
      <section className="analytics-section">
        <div className="section-title-row">
          <div>
            <span className="section-kicker">PERFORMANCE INSIGHTS</span>
            <h3>Analytics & impact</h3>
            <p className="analytics-subtitle">Insights calculated from your current FoodLoop records.</p>
          </div>
          <span className="analytics-live"><span className="online-dot"></span> LIVE DATA</span>
        </div>

        <div className="analytics-summary">
          <div className="analytics-stat"><span>🍱</span><p>Total food quantity</p><h2>{analytics.totalServings}</h2><small>Servings in your listings</small></div>
          <div className="analytics-stat"><span>🤝</span><p>Accepted requests</p><h2>{analytics.accepted}</h2><small>Requests approved</small></div>
          <div className="analytics-stat"><span>📦</span><p>Collected requests</p><h2>{analytics.collected}</h2><small>Collections completed</small></div>
          <div className="analytics-stat"><span>⏳</span><p>Awaiting response</p><h2>{analytics.pending}</h2><small>Pending requests</small></div>
        </div>

        <div className="analytics-grid">
          <div className="analytics-card">
            <div className="analytics-card-heading"><div><span className="section-kicker">FOOD DISTRIBUTION</span><h3>Category breakdown</h3></div><span className="analytics-icon">◈</span></div>
            {analytics.categoryData.map(item => (
              <div className="category-row" key={item.name}>
                <div className="category-info"><span>{item.name}</span><strong>{item.count}</strong></div>
                <div className="category-track"><div className="category-fill" style={{ width: `${item.count / analytics.maxCategory * 100}%` }} /></div>
              </div>
            ))}
            <p className="chart-footnote">Based on {currentFood.length} food listings.</p>
          </div>

          <div className="analytics-card">
            <div className="analytics-card-heading"><div><span className="section-kicker">REQUEST PERFORMANCE</span><h3>Request status</h3></div><span className="analytics-icon">◉</span></div>
            {statusData.map(item => (
              <div className="status-chart-row" key={item.label}>
                <div className="status-chart-label"><span>{item.label}</span><strong>{item.count}</strong></div>
                <div className="status-track"><div className={item.color} style={{ width: `${item.count / maxStatus * 100}%` }} /></div>
              </div>
            ))}
            <p className="chart-footnote">{analytics.totalRequests} total requests recorded.</p>
          </div>
        </div>
      </section>
    )
  }

  function renderOverview() {
    return (
      <>
        <section className="dashboard-hero">
          <div>
            <span className="hero-label">✳ MAKING EVERY MEAL COUNT</span>
            <h1>Hello, {user.name}!</h1>
            <p>{isNGO ? 'Discover available food donations and bring them to the people who need them.' : 'Your surplus food can make someone’s day. Let’s make a difference.'}</p>
          </div>
          <div className="hero-art">🥗</div>
        </section>

        <section className="overview-section">
          <div className="section-title-row">
            <div><span className="section-kicker">YOUR OVERVIEW</span><h3>At a glance</h3></div>
            <button className="refresh-button" onClick={refreshData}>↻ {loading ? 'Refreshing...' : 'Refresh'}</button>
          </div>

          <div className="overview-grid">
            <div className="overview-card"><span className="overview-icon green-icon">♧</span><p>{isNGO ? 'Available listings' : 'Total listings'}</p><h2>{currentFood.length}</h2><small>Food listings</small></div>
            <div className="overview-card"><span className="overview-icon orange-icon">♧</span><p>Available servings</p><h2>{analytics.totalServings}</h2><small>Servings of food</small></div>
            <div className="overview-card"><span className="overview-icon purple-icon">◷</span><p>Pending requests</p><h2>{analytics.pending}</h2><small>Awaiting action</small></div>
            <div className="overview-card"><span className="overview-icon blue-icon">✓</span><p>Completed collections</p><h2>{analytics.collected}</h2><small>Successfully collected</small></div>
          </div>
        </section>

        {renderAnalytics()}

        <div className="analytics-card recent-activity">
          <div className="analytics-card-heading"><div><span className="section-kicker">LATEST RECORDS</span><h3>Recent food listings</h3></div></div>
          {recentFood.length ? recentFood.map(food => (
            <div className="activity-item" key={food.id}>
              <div className="activity-food-icon">🥗</div>
              <div className="activity-details"><strong>{food.food_name}</strong><span>{food.category} · {food.location}</span></div>
              <div className="activity-quantity"><strong>{food.quantity}</strong><span>servings</span></div>
            </div>
          )) : <p className="empty-state">No food activity to display yet.</p>}
        </div>
      </>
    )
  }

  function renderMarketplace() {
    return (
      <section className="content-panel">
        <div className="panel-heading">
          <div><span className="section-kicker">DISCOVER DONATIONS</span><h3>Food available near you</h3><p>Find surplus food and request what your organisation needs.</p></div>
          <button className="refresh-button" onClick={loadAvailableFood}>↻ Refresh</button>
        </div>

        <div className="marketplace-filters">
          <input placeholder="⌕ Search food or location..." value={search} onChange={e => setSearch(e.target.value)} />
          <select value={filterCategory} onChange={e => setFilterCategory(e.target.value)}>
            <option value="All">All categories</option>
            {categories.map(item => <option key={item}>{item}</option>)}
          </select>
        </div>

        <div style={{ margin: '15px 0' }}>
          <button className="refresh-button" onClick={getMyLocation} disabled={gettingLocation}>
            {gettingLocation ? 'Finding location...' : '📍 Find food near me'}
          </button>
          {userLocation && <span style={{ marginLeft: 12 }}>Location enabled ✓</span>}
        </div>

        <h3 style={{ margin: '20px 0 10px' }}>Food donation map</h3>
        <FoodMap foods={filteredFood} userLocation={userLocation} />

        <div className="new-food-grid">
          {filteredFood.map(food => (
            <article className="new-food-card" key={food.id}>
              <div className="new-food-image">
                {food.category === 'Fruits and Vegetables' ? '🥑' : food.category === 'Bakery Items' ? '🥐' : food.category === 'Dairy Products' ? '🥛' : food.category === 'Packaged Food' ? '🥡' : '🍛'}
              </div>
              <div className="new-food-body">
                <span className="food-type-label">{food.category}</span>
                <h3>{food.food_name}</h3>
                <p>📍 {food.location}</p>
                <p>📦 {food.quantity} servings available</p>
                {food.ready_at && (
                  <p>🟢 Ready for pickup: {new Date(food.ready_at).toLocaleString()}</p>
                )}
                <p>◷ Pickup by: {new Date(food.deadline).toLocaleString()}</p>
                {food.distance_km != null && <p>📏 {Number(food.distance_km).toFixed(1)} km away</p>}

                {food.pickup_slots?.length > 0 && (
                  <>
                    <label>Choose pickup time</label>
                    <select value={selectedSlots[food.id] || ''} onChange={e => setSelectedSlots(prev => ({ ...prev, [food.id]: e.target.value }))}>
                      <option value="">Select a pickup slot</option>
                      {food.pickup_slots.map((slot, index) => <option key={index} value={slot}>{new Date(slot).toLocaleString()}</option>)}
                    </select>
                  </>
                )}

                <input type="number" min="1" max={food.quantity} placeholder="Quantity to request" value={requestQuantities[food.id] || ''} onChange={e => setRequestQuantities(prev => ({ ...prev, [food.id]: e.target.value }))} />
                <button className="card-action" onClick={() => requestFood(food.id)}>Request food →</button>
              </div>
            </article>
          ))}
        </div>

        {filteredFood.length === 0 && <p className="empty-state">No matching food listings found.</p>}
      </section>
    )
  }

  function renderMyRequests() {
    return (
      <section className="content-panel">
        <div className="panel-heading">
          <div><span className="section-kicker">YOUR ACTIVITY</span><h3>My food requests</h3><p>Track the status of your collection requests.</p></div>
          <button className="refresh-button" onClick={loadMyRequests}>↻ Refresh</button>
        </div>

        {myRequests.map(request => (
          <div className="new-request-row" key={request.id}>
            <div>
              <strong>{request.food_name}</strong>
              <p>{request.requested_quantity} servings · {request.location}</p>
              {request.ready_at && <p>🟢 Ready: {new Date(request.ready_at).toLocaleString()}</p>}
              {request.pickup_slot && <p>🕒 Pickup: {new Date(request.pickup_slot).toLocaleString()}</p>}
              <p>Pickup status: {request.pickup_status}</p>
            </div>
            <Status value={request.status} />
            {request.status === 'accepted' && (
              <button className="card-action small-action" onClick={() => collectFood(request.id)}>Mark collected</button>
            )}
            <TrackingPanel request={request} user={user} onMessage={setMessage} />
          </div>
        ))}

        {myRequests.length === 0 && <p className="empty-state">Your requests will appear here.</p>}
      </section>
    )
  }

  function renderDonationForm() {
    return (
      <section className="content-panel">
        <div className="panel-heading">
          <div><span className="section-kicker">CONTRIBUTE TO YOUR COMMUNITY</span><h3>{editingId ? 'Update food donation' : 'Create a food donation'}</h3><p>Share surplus food with organisations in your area.</p></div>
          <span className="form-illustration">🥬</span>
        </div>

        <form className="new-food-form" onSubmit={saveFood}>
          <div>
            <label>Food name</label>
            <input value={foodName} onChange={e => setFoodName(e.target.value)} placeholder="e.g. Vegetable Biryani" required />
          </div>
          <div>
            <label>Quantity (servings)</label>
            <input type="number" min="1" value={quantity} onChange={e => setQuantity(e.target.value)} placeholder="Enter quantity" required />
          </div>
          <div>
            <label>Food category</label>
            <select value={category} onChange={e => setCategory(e.target.value)}>
              {categories.map(item => <option key={item}>{item}</option>)}
            </select>
          </div>
          <div>
            <label>Pickup location</label>
            <input value={location} onChange={e => setLocation(e.target.value)} placeholder="Enter full address, area and city" required />
            <small>We'll automatically find the map coordinates from this address.</small>
          </div>
          <div className="form-full">
            <label>Food ready for pickup date and time</label>
            <input type="datetime-local" min={new Date().toISOString().slice(0, 16)} value={readyAt} onChange={e => setReadyAt(e.target.value)} />
            <small>Tell NGOs when the food will actually be ready to collect.</small>
          </div>
          <div className="form-full">
            <label>Pickup deadline</label>
            <input type="datetime-local" min={new Date().toISOString().slice(0, 16)} value={deadline} onChange={e => setDeadline(e.target.value)} required />
          </div>

          <div className="form-full">
            <label>Available pickup slots</label>
            <p>Add the times when an NGO can collect this food.</p>
            {pickupSlots.map((slot, index) => (
              <div key={index} className="pickup-slot-row" style={{ display: 'flex', gap: 10, marginBottom: 10 }}>
                <input type="datetime-local" value={slot} onChange={e => updatePickupSlot(index, e.target.value)} />
                <button type="button" className="delete-button" onClick={() => removePickupSlot(index)}>Remove</button>
              </div>
            ))}
            <button type="button" className="refresh-button" onClick={addPickupSlot}>+ Add pickup slot</button>
          </div>

          <div className="form-full form-buttons">
            <button className="card-action" type="submit">{editingId ? 'Update donation →' : '+ Publish food donation'}</button>
            {editingId && <button className="refresh-button" type="button" onClick={resetFoodForm}>Cancel</button>}
          </div>
        </form>
      </section>
    )
  }

  function renderMyDonations() {
    return (
      <section className="content-panel">
        <div className="panel-heading">
          <div><span className="section-kicker">YOUR CONTRIBUTIONS</span><h3>My food listings</h3></div>
          <button className="refresh-button" onClick={loadFood}>↻ Refresh</button>
        </div>

        <div className="new-food-grid">
          {foodList.map(food => (
            <article className="new-food-card" key={food.id}>
              <div className="new-food-image">🍲</div>
              <div className="new-food-body">
                <span className="food-type-label">{food.category}</span>
                <h3>{food.food_name}</h3>
                <p>📦 {food.quantity} servings</p>
                <p>📍 {food.location}</p>
                {food.ready_at && <p>🟢 Ready: {new Date(food.ready_at).toLocaleString()}</p>}
                <p>◷ Deadline: {new Date(food.deadline).toLocaleString()}</p>
                {food.pickup_slots?.length > 0 && <p>🕒 {food.pickup_slots.length} pickup slots available</p>}
                <Status value={isExpired(food.deadline) ? 'expired' : food.status} />
                <div className="food-card-actions">
                  <button className="refresh-button" onClick={() => startEdit(food)}>Edit</button>
                  <button className="delete-button" onClick={() => deleteFood(food.id)}>Delete</button>
                </div>
              </div>
            </article>
          ))}
        </div>

        {foodList.length === 0 && <p className="empty-state">Your food donations will appear here.</p>}
      </section>
    )
  }

  function renderIncomingRequests() {
    return (
      <section className="content-panel">
        <div className="panel-heading">
          <div><span className="section-kicker">COORDINATE COLLECTIONS</span><h3>Incoming NGO requests</h3></div>
          <button className="refresh-button" onClick={loadRequests}>↻ Refresh</button>
        </div>

        {requests.map(request => (
          <div className="new-request-row" key={request.id}>
            <div>
              <strong>{request.food_name}</strong>
              <p>NGO: {request.ngo_name} · {request.requested_quantity} servings</p>
              {request.ready_at && <p>🟢 Food ready: {new Date(request.ready_at).toLocaleString()}</p>}
              {request.pickup_slot && <p>🕒 Requested pickup: {new Date(request.pickup_slot).toLocaleString()}</p>}
              <p>Pickup status: {request.pickup_status}</p>
            </div>
            <Status value={request.status} />
            {request.status === 'pending' && (
              <div className="request-actions">
                <button onClick={() => decideRequest(request.id, 'accepted')}>Accept</button>
                <button onClick={() => decideRequest(request.id, 'rejected')}>Reject</button>
              </div>
            )}
            <TrackingPanel request={request} user={user} onMessage={setMessage} />
          </div>
        ))}

        {requests.length === 0 && <p className="empty-state">No incoming requests yet.</p>}
      </section>
    )
  }

  if (!user) {
    return (
      <div className="auth-layout">
        <div className="auth-visual">
          <div className="auth-brand">🥬 FoodLoop</div>
          <div className="auth-visual-content">
            <span className="auth-tag">FOOD WITH A PURPOSE</span>
            <h1>Good food<br />should never<br /><em>go to waste.</em></h1>
            <p>Connecting surplus food with communities that need it. Every meal saved makes a difference.</p>
            <div className="auth-impact"><span>🌱</span><div><strong>Small actions. Big impact.</strong><p>Join the food rescue movement.</p></div></div>
          </div>
          <div className="auth-visual-footer">A better way to share. A better way to care.</div>
        </div>

        <div className="auth-panel">
          <div className="auth-mobile-brand">🥬 FoodLoop</div>
          <div className="auth-form-wrap">
            <span className="auth-tag">{isRegister ? 'JOIN THE MOVEMENT' : 'WELCOME BACK'}</span>
            <h2>{isRegister ? 'Create your account' : 'Let’s make a difference.'}</h2>
            <p className="auth-description">{isRegister ? 'Create an account and start making an impact.' : 'Sign in to continue your food rescue journey.'}</p>

            <form onSubmit={isRegister ? handleRegister : handleLogin}>
              {isRegister && (
                <>
                  <label>Your name</label>
                  <input value={name} onChange={e => setName(e.target.value)} placeholder="Enter your name" required />
                  <label>Account type</label>
                  <select value={role} onChange={e => setRole(e.target.value)}>
                    <option value="provider">Food Provider</option>
                    <option value="ngo">NGO / Organisation</option>
                  </select>
                </>
              )}
              <label>Email address</label>
              <input type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="you@example.com" required />
              <label>Password</label>
              <input type="password" value={password} onChange={e => setPassword(e.target.value)} placeholder="Enter your password" required />
              <button className="auth-submit" type="submit">{isRegister ? 'Create account →' : 'Sign in →'}</button>
            </form>

            {message && <p className="message">{message}</p>}
            <div className="auth-switch">
              {isRegister ? 'Already have an account?' : 'New to FoodLoop?'}
              <button onClick={() => { setIsRegister(!isRegister); setMessage('') }}>{isRegister ? 'Sign in' : 'Create an account'}</button>
            </div>
          </div>
          <p className="auth-bottom">© 2026 FoodLoop · Making food count.</p>
        </div>
      </div>
    )
  }

  const navItems = isNGO
    ? ['Dashboard', 'Explore food', 'My requests', 'Analytics']
    : ['Dashboard', 'My donations', 'Add donation', 'Incoming requests', 'Analytics']

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="sidebar-brand">🥬 FoodLoop<small>FOOD RESCUE PLATFORM</small></div>
        <p className="sidebar-label">WORKSPACE</p>

        {navItems.map(item => (
          <button key={item} className={`sidebar-link ${activePage === item ? 'active' : ''}`} onClick={() => setActivePage(item)}>
            <span>{item === 'Dashboard' ? '▦' : item === 'Analytics' ? '◈' : item.includes('request') || item.includes('requests') ? '♧' : item.includes('Explore') ? '⌕' : item.includes('Add') ? '＋' : '▤'}</span>
            {item}
          </button>
        ))}

        <div className="sidebar-bottom">
          <div className="sidebar-profile">
            <div className="profile-avatar">{user.name?.charAt(0).toUpperCase()}</div>
            <div className="profile-info"><strong>{user.name}</strong><span>{isNGO ? 'NGO account' : 'Food provider'}</span></div>
          </div>
          <button className="sidebar-logout" onClick={logout}>↪ Sign out</button>
        </div>
      </aside>

      <main className="main-content">
        <header className="dashboard-header">
          <div><span className="header-date">FOODLOOP / WORKSPACE</span><h2>{activePage}</h2><p>Manage your food rescue operations.</p></div>
          <div className="header-user"><span className="online-dot"></span>{user.name}<div className="profile-avatar">{user.name?.charAt(0).toUpperCase()}</div></div>
        </header>

        {activePage === 'Dashboard' && renderOverview()}
        {activePage === 'Analytics' && renderAnalytics()}
        {activePage === 'Explore food' && renderMarketplace()}
        {activePage === 'My requests' && renderMyRequests()}
        {activePage === 'Add donation' && renderDonationForm()}
        {activePage === 'My donations' && renderMyDonations()}
        {activePage === 'Incoming requests' && renderIncomingRequests()}

        {message && <div className="toast-message">{message}</div>}
        <footer className="dashboard-footer">FoodLoop · Rescue food. Reduce waste. Make a difference.</footer>
      </main>
    </div>
  )
}

export default App
