from django.urls import path

from . import views

urlpatterns = [
    path("company/offers", views.OffresEntrepriseView.as_view(), name="offres-entreprise"),
    path(
        "company/offers/<int:pk>",
        views.OffreEntrepriseView.as_view(),
        name="offre-entreprise",
    ),
    path(
        "company/offers/<int:pk>/publish",
        views.PublierOffreView.as_view(),
        name="offre-publier",
    ),
    path(
        "company/offers/<int:pk>/close",
        views.FermerOffreView.as_view(),
        name="offre-fermer",
    ),
]
