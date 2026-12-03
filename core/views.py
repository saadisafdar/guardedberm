import json
from django.shortcuts import render, redirect, get_object_or_404
from django.contrib.auth import authenticate, login, logout, update_session_auth_hash
from django.contrib.auth.models import User
from django.contrib.auth.decorators import login_required
from django.http import JsonResponse
from django.views.decorators.http import require_POST
from django.views.decorators.csrf import ensure_csrf_cookie

from .models import UserProfile, HazardReport, ReportUpvote, Alert


def _parse_json(request):
    try:
        return json.loads(request.body.decode('utf-8'))
    except Exception:
        return {}


def _serialize_report(report, user):
    owner_name = ''
    if hasattr(report.owner, 'profile') and report.owner.profile.full_name:
        owner_name = report.owner.profile.full_name
    elif report.owner.first_name:
        owner_name = report.owner.first_name

    return {
        'id': str(report.id),
        'category': report.category,
        'severity': report.severity,
        'roadStatus': report.road_status,
        'impactTags': report.impact_tags or [],
        'locationName': report.location_name,
        'description': report.description,
        'lat': report.lat,
        'lon': report.lon,
        'status': report.status,
        'upvotes': report.upvotes,
        'timestamp': report.created_at.isoformat(),
        'ownerName': owner_name,
        'isOwner': report.owner_id == user.id,
        'hasVoted': ReportUpvote.objects.filter(report=report, user=user).exists(),
        'photoUrl': report.photo.url if report.photo else '',
    }


def _serialize_alert(alert):
    return {
        'id': alert.alert_key or str(alert.id),
        'dbId': alert.id,
        'category': alert.category,
        'severity': alert.severity,
        'title': alert.title,
        'message': alert.message,
        'lat': alert.lat,
        'lon': alert.lon,
        'dismissed': alert.dismissed,
        'createdAt': alert.created_at.isoformat(),
    }


# ---------------- PAGE VIEWS ---------------- #

@ensure_csrf_cookie
def index_view(request):
    if request.user.is_authenticated:
        return redirect('dashboard')
    return render(request, 'index.html')


@ensure_csrf_cookie
@login_required
def dashboard_view(request):
    UserProfile.objects.get_or_create(user=request.user)
    return render(request, 'dashboard.html')


@ensure_csrf_cookie
@login_required
def saferoute_view(request):
    return render(request, 'saferoute.html')


@ensure_csrf_cookie
@login_required
def report_view(request):
    return render(request, 'report.html')


@ensure_csrf_cookie
@login_required
def feed_view(request):
    return render(request, 'feed.html')


@ensure_csrf_cookie
@login_required
def alerts_view(request):
    return render(request, 'alerts.html')


@ensure_csrf_cookie
@login_required
def profile_view(request):
    return render(request, 'profile.html')


def logout_redirect_view(request):
    logout(request)
    return redirect('index')


# ---------------- AUTH APIs ---------------- #

@require_POST
def api_login(request):
    data = _parse_json(request)
    email = data.get('email', '').strip().lower()
    password = data.get('password', '')
    user = authenticate(request, username=email, password=password)
    if not user:
        return JsonResponse({'error': 'Invalid email or password.'}, status=400)
    login(request, user)
    UserProfile.objects.get_or_create(user=user)
    return JsonResponse({'ok': True})


@require_POST
def api_register(request):
    data = _parse_json(request)
    name = data.get('name', '').strip()
    email = data.get('email', '').strip().lower()
    password = data.get('password', '')
    confirm = data.get('confirmPassword', '')

    if not name or not email or not password:
        return JsonResponse({'error': 'All fields are required.'}, status=400)
    if password != confirm:
        return JsonResponse({'error': 'Passwords do not match.'}, status=400)
    if User.objects.filter(username=email).exists():
        return JsonResponse({'error': 'An account with this email already exists.'}, status=400)

    user = User.objects.create_user(username=email, email=email, password=password, first_name=name)
    UserProfile.objects.create(user=user, full_name=name)
    login(request, user)
    return JsonResponse({'ok': True})


@require_POST
def api_logout(request):
    logout(request)
    return JsonResponse({'ok': True})


# ---------------- STATE, PROFILE & PREFERENCES APIs ---------------- #

@login_required
def api_init(request):
    profile, _ = UserProfile.objects.get_or_create(
        user=request.user,
        defaults={'full_name': request.user.first_name}
    )
    reports = [_serialize_report(r, request.user) for r in HazardReport.objects.select_related('owner', 'owner__profile').all()]
    alerts = [_serialize_alert(a) for a in Alert.objects.filter(user=request.user)]

    secondary = None
    if profile.secondary_lat is not None and profile.secondary_lon is not None:
        secondary = {
            'name': profile.secondary_name or 'Saved location',
            'lat': profile.secondary_lat,
            'lon': profile.secondary_lon,
        }

    return JsonResponse({
        'user': {
            'id': request.user.id,
            'name': profile.full_name or request.user.first_name,
            'email': request.user.email,
        },
        'coords': {
            'lat': profile.home_lat,
            'lon': profile.home_lon,
        },
        'preferences': {
            'geofenceRadius': profile.geofence_radius,
            'travelMode': profile.travel_mode,
            'secondaryLocation': secondary,
        },
        'reports': reports,
        'alerts': alerts,
    })


@login_required
@require_POST
def api_update_profile(request):
    data = _parse_json(request)
    name = data.get('name', '').strip()
    email = data.get('email', '').strip().lower()

    if not name or not email:
        return JsonResponse({'error': 'Name and email are required.'}, status=400)
    if User.objects.filter(username=email).exclude(id=request.user.id).exists():
        return JsonResponse({'error': 'Email is already in use.'}, status=400)

    request.user.first_name = name
    request.user.email = email
    request.user.username = email
    request.user.save()

    profile, _ = UserProfile.objects.get_or_create(user=request.user)
    profile.full_name = name
    profile.save()

    return JsonResponse({'user': {'id': request.user.id, 'name': name, 'email': email}})


@login_required
@require_POST
def api_change_password(request):
    data = _parse_json(request)
    current = data.get('currentPassword', '')
    new_pass = data.get('newPassword', '')
    confirm = data.get('confirmPassword', '')

    if len(new_pass) < 6:
        return JsonResponse({'error': 'New password must be at least 6 characters.'}, status=400)
    if new_pass != confirm:
        return JsonResponse({'error': 'New password and confirmation do not match.'}, status=400)
    if not request.user.check_password(current):
        return JsonResponse({'error': 'Current password is incorrect.'}, status=400)

    request.user.set_password(new_pass)
    request.user.save()
    update_session_auth_hash(request, request.user)
    return JsonResponse({'ok': True})


@login_required
@require_POST
def api_save_coords(request):
    data = _parse_json(request)
    try:
        lat = float(data.get('lat'))
        lon = float(data.get('lon'))
        if not (-90 <= lat <= 90 and -180 <= lon <= 180):
            raise ValueError()
    except (TypeError, ValueError):
        return JsonResponse({'error': 'Invalid coordinates provided.'}, status=400)

    profile, _ = UserProfile.objects.get_or_create(user=request.user)
    profile.home_lat = lat
    profile.home_lon = lon
    profile.save()

    return JsonResponse({'coords': {'lat': lat, 'lon': lon}})


@login_required
@require_POST
def api_save_preferences(request):
    data = _parse_json(request)
    profile, _ = UserProfile.objects.get_or_create(user=request.user)

    if 'geofenceRadius' in data:
        try:
            radius = int(data['geofenceRadius'])
            profile.geofence_radius = max(1, min(25, radius))
        except (TypeError, ValueError):
            pass

    if 'travelMode' in data and data['travelMode'] in ('Car', 'Motorcycle', 'Pedestrian'):
        profile.travel_mode = data['travelMode']

    if 'secondaryLocation' in data and data['secondaryLocation']:
        sec = data['secondaryLocation']
        try:
            s_lat = float(sec.get('lat'))
            s_lon = float(sec.get('lon'))
            if not (-90 <= s_lat <= 90 and -180 <= s_lon <= 180):
                raise ValueError()
            profile.secondary_name = str(sec.get('name', 'Saved location')).strip() or 'Saved location'
            profile.secondary_lat = s_lat
            profile.secondary_lon = s_lon
        except (TypeError, ValueError):
            return JsonResponse({'error': 'Invalid secondary location coordinates.'}, status=400)

    profile.save()
    return JsonResponse({'ok': True})


# ---------------- REPORTS APIs ---------------- #

@login_required
def api_reports(request):
    if request.method == 'GET':
        reports = [_serialize_report(r, request.user) for r in HazardReport.objects.select_related('owner', 'owner__profile').all()]
        return JsonResponse({'reports': reports})

    if request.method == 'POST':
        if request.content_type and 'multipart/form-data' in request.content_type:
            category = request.POST.get('category', '').strip()
            severity = request.POST.get('severity', 'Moderate').strip()
            road_status = request.POST.get('roadStatus', 'Passable with Caution').strip()
            location_name = request.POST.get('locationName', '').strip()
            description = request.POST.get('description', '').strip()
            lat_raw = request.POST.get('lat')
            lon_raw = request.POST.get('lon')
            photo = request.FILES.get('photo')
            try:
                impact_tags = json.loads(request.POST.get('impactTags', '[]'))
            except Exception:
                impact_tags = []
        else:
            data = _parse_json(request)
            category = data.get('category', '').strip()
            severity = data.get('severity', 'Moderate').strip()
            road_status = data.get('roadStatus', 'Passable with Caution').strip()
            location_name = data.get('locationName', '').strip()
            description = data.get('description', '').strip()
            lat_raw = data.get('lat')
            lon_raw = data.get('lon')
            impact_tags = data.get('impactTags', [])
            photo = None

        try:
            lat = float(lat_raw)
            lon = float(lon_raw)
        except (TypeError, ValueError):
            return JsonResponse({'error': 'Invalid GPS coordinates.'}, status=400)

        if not category or not description:
            return JsonResponse({'error': 'Category and description are required.'}, status=400)

        report = HazardReport.objects.create(
            owner=request.user,
            category=category,
            severity=severity if severity in ('Low', 'Moderate', 'High', 'Critical') else 'Moderate',
            road_status=road_status or 'Passable with Caution',
            impact_tags=impact_tags if isinstance(impact_tags, list) else [],
            location_name=location_name,
            description=description,
            lat=lat,
            lon=lon,
            photo=photo,
        )
        return JsonResponse({'report': _serialize_report(report, request.user)}, status=201)

    return JsonResponse({'error': 'Method not allowed'}, status=405)


@login_required
@require_POST
def api_upvote_report(request, report_id):
    report = get_object_or_404(HazardReport, id=report_id)
    _, created = ReportUpvote.objects.get_or_create(report=report, user=request.user)
    if not created:
        return JsonResponse({'error': 'You have already upvoted this report.'}, status=400)

    report.upvotes = report.vote_records.count()
    if report.upvotes >= 3 and report.status == 'Unverified':
        report.status = 'Corroborated'
    report.save()

    return JsonResponse({'report': _serialize_report(report, request.user)})


@login_required
@require_POST
def api_delete_report(request, report_id):
    report = get_object_or_404(HazardReport, id=report_id, owner=request.user)
    report.delete()
    return JsonResponse({'deleted': True})


# ---------------- ALERTS APIs ---------------- #

@login_required
def api_alerts(request):
    if request.method == 'GET':
        alerts = [_serialize_alert(a) for a in Alert.objects.filter(user=request.user)]
        return JsonResponse({'alerts': alerts})

    if request.method == 'POST':
        data = _parse_json(request)
        alert_key = str(data.get('id', '')).strip()
        category = str(data.get('category', 'community')).strip()
        title = data.get('title', '').strip()
        message = data.get('message', '').strip()
        severity = data.get('severity', 'moderate').strip().lower()
        lat = data.get('lat')
        lon = data.get('lon')

        if alert_key and Alert.objects.filter(user=request.user, alert_key=alert_key).exists():
            existing = Alert.objects.get(user=request.user, alert_key=alert_key)
            return JsonResponse({'alert': _serialize_alert(existing)})

        alert = Alert.objects.create(
            user=request.user,
            alert_key=alert_key,
            category=category or 'community',
            title=title,
            message=message,
            severity=severity if severity in ('moderate', 'high', 'critical') else 'moderate',
            lat=float(lat) if lat is not None else None,
            lon=float(lon) if lon is not None else None,
        )
        return JsonResponse({'alert': _serialize_alert(alert)}, status=201)

    return JsonResponse({'error': 'Method not allowed'}, status=405)


@login_required
@require_POST
def api_dismiss_alert(request, alert_key):
    alert = Alert.objects.filter(user=request.user, alert_key=alert_key).first()
    if not alert and alert_key.isdigit():
        alert = Alert.objects.filter(user=request.user, id=int(alert_key)).first()
    if alert:
        alert.dismissed = True
        alert.save()
    return JsonResponse({'dismissed': True})